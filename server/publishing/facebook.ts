// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { StorageDriver } from '../storage/types'
import type { Platform } from '../media/mp4'
import { FACEBOOK_REELS_MAX_SEC } from '../media/mp4'
import { META_GRAPH_VERSION } from '../platforms/meta'
import { PublishError, type PublishAdapter, type PublishContext, type StepResult } from './types'
import { composeCaption } from './caption'
import { parsePhotos, type PhotoItem } from '../../shared/photos'

// Facebook Page Reels adapter via /{page_id}/video_reels (tested Nov 2026).
//
// Steps:
//   1. Check the 30 Reels per Page per 24 hours limit. Full: defer until the oldest slot is past 24 hours.
//   2. upload_phase=start, video_id goes into the checkpoint right away.
//   3. Stream the video from storage to rupload.facebook.com. If it drops, the next step asks for
//      bytes_transferred and resumes from there.
//   4. Cover (if any) via /{video_id}/thumbnails before finish. Failure is only a warning.
//   5. upload_phase=finish. Schedule still far off: video_state=SCHEDULED and Facebook publishes right on time.
//      Already close: wait until the time comes, then PUBLISHED. Finish is never sent twice.
//   6. Poll the status until publishing_phase completes.
// Videos over 90 seconds go through /{page_id}/videos with a chunked upload (start, transfer per chunk, finish).
// Testing in Nov 2026 showed a 2-minute vertical video through this path still shows as a Reel.

export type FetchLike = (url: string, init: RequestInit & { duplex?: 'half' }) => Promise<Response>

export interface FacebookDeps {
  fetch?: FetchLike
  pageToken: (ctx: PublishContext) => Promise<string>
  // The storage holding this content's files, from its storage_ref.
  storage: (workspaceId: string, storageRef: string | null) => Promise<StorageDriver>
  // API Reels limit per Page per rolling 24 hours. null means go ahead, a number is when the next slot opens.
  nextSlot: (ctx: PublishContext) => Promise<number | null>
}

const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`
const RUPLOAD = `https://rupload.facebook.com/video-upload/${META_GRAPH_VERSION}`
// Page video uploads use the graph-video host, chunks are sent as multipart video_file_chunk.
const GRAPH_VIDEO = `https://graph-video.facebook.com/${META_GRAPH_VERSION}`
// Each chunk is read into memory before sending, so it's capped to stay safe on a Worker (128 MB).
const VIDEO_CHUNK_MAX = 32 * 1024 * 1024
const VIDEO_CHUNKS_PER_STEP = 6
// Facebook accepts scheduled_publish_time at least 10 minutes ahead. We add a margin to stay off the exact limit.
const SCHEDULE_MIN_MS = 15 * 60_000
const POLL_MS = 30_000
const MAX_POLLS = 40
export const FACEBOOK_REELS_LIMIT = 30

// upload_phase=start response. video_reels only returns video_id, /videos also returns the session and first chunk.
interface StartResponse { video_id?: string, upload_session_id?: string, start_offset?: string, end_offset?: string }

interface Checkpoint {
  // reels for video_reels (up to 90 seconds), video for /{page_id}/videos.
  mode?: 'reels' | 'video'
  videoId?: string
  sessionId?: string
  offset?: number
  end?: number
  size?: number
  uploaded?: boolean
  thumbDone?: boolean
  // Finish already sent. The mode and publish time used are saved so it isn't sent again.
  finished?: 'SCHEDULED' | 'PUBLISHED'
  publishAt?: number | null
  postId?: string | null
  polls?: number
  warning?: { code: string, message: string }
}

export function facebookAdapter(deps: FacebookDeps): PublishAdapter {
  const doFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init as RequestInit))

  return {
    async step(ctx): Promise<StepResult> {
      const { content, target, channel, now } = ctx
      if (content.kind === 'photo' || content.kind === 'carousel') return photoStep(doFetch, deps, ctx, parsePhotos(content.mediaJson))
      if (!content.videoPath) throw new PublishError('video_missing', 'File video tidak ada di konten ini.', true)
      const cp: Checkpoint = { ...(ctx.checkpoint as Checkpoint | null ?? {}) }
      const long = (cp.mode ?? ((content.durationSec ?? 0) > FACEBOOK_REELS_MAX_SEC ? 'video' : 'reels')) === 'video'
      const token = await deps.pageToken(ctx)
      const pageId = channel.externalId

      if (!cp.videoId) {
        const slot = await deps.nextSlot(ctx)
        if (slot !== null) {
          return { kind: 'continue', checkpoint: { ...cp }, delayMs: Math.max(60_000, slot - now + 60_000), notice: { level: 'warn', code: 'facebook_limit_deferred', data: { retryAt: slot } } }
        }
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        const size = content.videoBytes ?? (await storage.head(content.videoPath))?.size
        if (!size) throw new PublishError('video_missing', 'File video tidak ditemukan di penyimpanan.', true)
        const start = long
          ? await graphCall<StartResponse>(doFetch, `${GRAPH_VIDEO}/${pageId}/videos`, form({ upload_phase: 'start', file_size: String(size), access_token: token }))
          : await graphCall<StartResponse>(doFetch, `${GRAPH}/${pageId}/video_reels`, form({ upload_phase: 'start', access_token: token }))
        if (!start.video_id) throw new PublishError('facebook_no_video_id', 'Facebook tidak mengembalikan ID video.', false)
        cp.mode = long ? 'video' : 'reels'
        cp.videoId = start.video_id
        cp.size = size
        if (start.upload_session_id) {
          cp.sessionId = start.upload_session_id
          cp.offset = Number(start.start_offset ?? 0)
          cp.end = Number(start.end_offset ?? size)
        }
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.uploaded && long) {
        // Chunks are sent from the start_offset Facebook asks for. If the connection drops, the same chunk is sent
        // again from the last offset in the checkpoint.
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        for (let i = 0; i < VIDEO_CHUNKS_PER_STEP && cp.offset! < cp.size!; i++) {
          const length = Math.min(Math.max(cp.end! - cp.offset!, 1), VIDEO_CHUNK_MAX, cp.size! - cp.offset!)
          const body = new FormData()
          body.set('upload_phase', 'transfer')
          body.set('upload_session_id', cp.sessionId!)
          body.set('start_offset', String(cp.offset))
          body.set('access_token', token)
          body.set('video_file_chunk', new Blob([new Uint8Array(await storage.getRange(content.videoPath, cp.offset!, length))], { type: 'application/octet-stream' }), 'chunk')
          const next = await graphCall<{ start_offset?: string, end_offset?: string }>(doFetch, `${GRAPH_VIDEO}/${pageId}/videos`, body)
          cp.offset = Number(next.start_offset ?? cp.offset! + length)
          cp.end = Number(next.end_offset ?? cp.size)
          await ctx.saveCheckpoint({ ...cp })
        }
        if (cp.offset! < cp.size!) return { kind: 'continue', checkpoint: { ...cp }, delayMs: 1000 }
        cp.uploaded = true
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.uploaded) {
        // Resuming: ask Facebook how many bytes it already has.
        let offset = 0
        if (ctx.checkpoint && (ctx.checkpoint as Checkpoint).videoId) {
          const st = await videoStatus(doFetch, cp.videoId, token)
          offset = st.uploaded ?? 0
          if (st.uploadComplete) offset = cp.size!
        }
        if (offset < cp.size!) {
          const storage = await deps.storage(target.workspaceId, content.storageRef)
          const length = cp.size! - offset
          const res = await call(doFetch, `${RUPLOAD}/${cp.videoId}`, {
            method: 'POST',
            headers: { 'authorization': `OAuth ${token}`, 'offset': String(offset), 'file_size': String(cp.size), 'content-length': String(length) },
            body: sizedBody(await storage.getRangeStream(content.videoPath, offset, length), length),
            duplex: 'half',
          })
          const data = await res.json().catch(() => null) as { success?: boolean, debug_info?: { message?: string } } | null
          if (!res.ok || !data?.success) throw metaPublishError(res.status, data as MetaErrorBody, `Upload ke Facebook gagal: ${data?.debug_info?.message ?? `HTTP ${res.status}`}`)
        }
        cp.uploaded = true
        await ctx.saveCheckpoint({ ...cp })
      }

      if (content.coverPath && !cp.thumbDone) {
        cp.thumbDone = true
        const warning = await setThumbnail(doFetch, deps, ctx, cp.videoId, token)
        if (warning) cp.warning = warning
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.finished) {
        const ahead = target.scheduledAt - now
        // Not time yet, and too close for Facebook to schedule: wait until the time comes.
        if (ahead > 30_000 && ahead < SCHEDULE_MIN_MS) return { kind: 'continue', checkpoint: { ...cp }, delayMs: ahead }
        const scheduled = ahead >= SCHEDULE_MIN_MS
        // Marked before sending, so a finish that reached Facebook but whose response got lost isn't repeated.
        cp.finished = scheduled ? 'SCHEDULED' : 'PUBLISHED'
        cp.publishAt = scheduled ? target.scheduledAt : null
        await ctx.saveCheckpoint({ ...cp })
        const when = String(Math.floor(target.scheduledAt / 1000))
        const fin = await graphCall<{ success?: boolean, post_id?: string }>(doFetch, long ? `${GRAPH_VIDEO}/${pageId}/videos` : `${GRAPH}/${pageId}/video_reels`, form(long
          ? {
              upload_phase: 'finish',
              upload_session_id: cp.sessionId!,
              ...(content.title ? { title: content.title.slice(0, 255) } : {}),
              description: reelDescription(content),
              ...(scheduled ? { published: 'false', scheduled_publish_time: when } : {}),
              access_token: token,
            }
          : {
              upload_phase: 'finish',
              video_id: cp.videoId,
              video_state: cp.finished,
              ...(scheduled ? { scheduled_publish_time: when } : {}),
              description: reelDescription(content),
              access_token: token,
            })).catch(async (err: PublishError) => {
          // Finish was definitely rejected (not a network drop): safe to retry this stage from the start.
          if (err.code !== 'facebook_unreachable') {
            delete cp.finished
            delete cp.publishAt
            await ctx.saveCheckpoint({ ...cp })
          }
          throw err
        })
        cp.postId = fin.post_id ?? null
        await ctx.saveCheckpoint({ ...cp })
      }

      const st = await videoStatus(doFetch, cp.videoId, token)
      if (st.error) throw new PublishError('facebook_processing_failed', `Facebook gagal memproses video: ${st.error}`.slice(0, 300), true)
      if (!st.publishDone) {
        cp.polls = (cp.polls ?? 0) + 1
        if (cp.polls > MAX_POLLS) throw new PublishError('facebook_processing_timeout', 'Facebook belum selesai memproses video setelah 20 menit.', false)
        return { kind: 'continue', checkpoint: { ...cp }, delayMs: POLL_MS }
      }
      return {
        kind: 'published',
        postId: cp.videoId,
        postUrl: long ? `https://www.facebook.com/${pageId}/videos/${cp.videoId}` : `https://www.facebook.com/reel/${cp.videoId}`,
        ...(cp.publishAt ? { publishedAt: cp.publishAt } : {}),
        ...(cp.warning ? { warning: cp.warning } : {}),
      }
    },
  }
}

// Page photo post. Each photo is uploaded unpublished first (published=false), straight from storage, so server
// disk works too. At publish time all photos are attached to one /feed post via attached_media. A single photo
// takes the same path. The post is marked before sending. If the response is lost, the Page's latest posts are
// checked first so it doesn't go out twice.
interface PhotoCheckpoint { photoIds?: string[], postingAt?: number, postId?: string }

async function photoStep(doFetch: FetchLike, deps: FacebookDeps, ctx: PublishContext, photos: PhotoItem[]): Promise<StepResult> {
  const { target, channel, now } = ctx
  if (!photos.length) throw new PublishError('photo_missing', 'Foto tidak ada di konten ini.', true)
  const cp: PhotoCheckpoint = { ...(ctx.checkpoint as PhotoCheckpoint | null ?? {}) }
  const token = await deps.pageToken(ctx)
  const pageId = channel.externalId

  cp.photoIds ??= []
  if (cp.photoIds.length < photos.length) {
    const storage = await deps.storage(target.workspaceId, ctx.content.storageRef)
    for (let i = cp.photoIds.length; i < photos.length; i++) {
      const file = await storage.get(photos[i]!.key)
      if (!file) throw new PublishError('photo_missing', `Foto ${i + 1} tidak ditemukan di penyimpanan.`, true)
      const body = new FormData()
      body.set('published', 'false')
      body.set('access_token', token)
      body.set('source', new Blob([await file.arrayBuffer()], { type: 'image/jpeg' }), `photo-${i + 1}.jpg`)
      const res = await graphCall<{ id?: string }>(doFetch, `${GRAPH}/${pageId}/photos`, body)
      if (!res.id) throw new PublishError('facebook_no_photo_id', 'Facebook tidak mengembalikan ID foto.', false)
      cp.photoIds.push(res.id)
      await ctx.saveCheckpoint({ ...cp })
    }
  }

  if (!cp.postId) {
    if (cp.postingAt) cp.postId = await findRecentPost(doFetch, pageId, token, cp.postingAt)
    if (!cp.postId) {
      if (target.scheduledAt - now > 30_000) return { kind: 'continue', checkpoint: { ...cp }, delayMs: target.scheduledAt - now }
      cp.postingAt = now
      await ctx.saveCheckpoint({ ...cp })
      const body = new URLSearchParams({ message: reelDescription(ctx.content), access_token: token })
      cp.photoIds.forEach((id, i) => body.set(`attached_media[${i}]`, JSON.stringify({ media_fbid: id })))
      const post = await graphCall<{ id?: string }>(doFetch, `${GRAPH}/${pageId}/feed`, body).catch(async (err: PublishError) => {
        if (err.code !== 'facebook_unreachable') {
          delete cp.postingAt
          await ctx.saveCheckpoint({ ...cp })
        }
        throw err
      })
      if (!post.id) throw new PublishError('facebook_no_post_id', 'Facebook tidak mengembalikan ID post.', false)
      cp.postId = post.id
      await ctx.saveCheckpoint({ ...cp })
    }
  }
  return { kind: 'published', postId: cp.postId, postUrl: `https://www.facebook.com/${cp.postId}` }
}

async function findRecentPost(doFetch: FetchLike, pageId: string, token: string, since: number): Promise<string | undefined> {
  const list = await graphCall<{ data?: { id: string, created_time?: string }[] }>(doFetch, `${GRAPH}/${pageId}/feed?fields=id,created_time&limit=5&access_token=${encodeURIComponent(token)}`, undefined, 'GET').catch(() => null)
  return list?.data?.find(p => p.created_time && Date.parse(p.created_time) >= since - 120_000)?.id
}

// Facebook Reels caption: the Facebook-specific text if there is one, otherwise the main text plus hashtags.
export function reelDescription(content: PublishContext['content']): string {
  const platformText = content.platformJson ? (JSON.parse(content.platformJson) as Partial<Record<Platform, { title?: string, caption?: string }>>).facebook : undefined
  return (platformText?.caption ?? composeCaption(content.text, content.hashtags)).trim().slice(0, 5000)
}

interface VideoStatus { uploaded: number | null, uploadComplete: boolean, publishDone: boolean, error: string | null }

async function videoStatus(doFetch: FetchLike, videoId: string, token: string): Promise<VideoStatus> {
  const data = await graphCall<{ status?: {
    video_status?: string
    uploading_phase?: { status?: string, bytes_transferred?: number, bytes_transfered?: number }
    processing_phase?: { status?: string, error?: { message?: string } }
    publishing_phase?: { status?: string, publish_status?: string, error?: { message?: string } }
  } }>(doFetch, `${GRAPH}/${videoId}?fields=status&access_token=${encodeURIComponent(token)}`, undefined, 'GET')
  const s = data.status ?? {}
  const up = s.uploading_phase
  const error = s.video_status === 'error' ? (s.processing_phase?.error?.message ?? s.publishing_phase?.error?.message ?? 'video_status error') : null
  return {
    uploaded: up?.bytes_transferred ?? up?.bytes_transfered ?? null,
    uploadComplete: up?.status === 'complete',
    // Regular Page videos sometimes lack publishing_phase, video_status ready is enough.
    publishDone: s.publishing_phase ? s.publishing_phase.status === 'complete' : s.video_status === 'ready',
    error,
  }
}

// Cover via POST /{video_id}/thumbnails with is_preferred (worked on a draft in testing).
async function setThumbnail(doFetch: FetchLike, deps: FacebookDeps, ctx: PublishContext, videoId: string, token: string): Promise<{ code: string, message: string } | null> {
  const storage = await deps.storage(ctx.target.workspaceId, ctx.content.storageRef)
  const file = await storage.get(ctx.content.coverPath!)
  if (!file) return { code: 'cover_missing', message: 'File cover tidak ditemukan di penyimpanan, cover tidak dipasang.' }
  const body = new FormData()
  body.set('is_preferred', 'true')
  body.set('access_token', token)
  body.set('source', new Blob([await file.arrayBuffer()], { type: ctx.content.coverPath!.endsWith('.png') ? 'image/png' : 'image/jpeg' }), 'cover')
  try {
    await graphCall(doFetch, `${GRAPH}/${videoId}/thumbnails`, body)
    return null
  }
  catch (err) {
    return { code: 'facebook_thumbnail_failed', message: `Cover gagal dipasang di Facebook, video tetap tayang. ${err instanceof Error ? err.message : ''}`.trim().slice(0, 300) }
  }
}

function form(values: Record<string, string>): URLSearchParams {
  return new URLSearchParams(values)
}

export type MetaErrorBody = { error?: { message?: string, code?: number, error_subcode?: number, is_transient?: boolean } } | null

async function graphCall<T>(doFetch: FetchLike, url: string, body?: URLSearchParams | FormData, method = 'POST'): Promise<T> {
  const res = await call(doFetch, url, { method, ...(body ? { body } : {}) })
  const data = await res.json().catch(() => null) as (T & MetaErrorBody) | null
  if (!res.ok || !data || data.error) throw metaPublishError(res.status, data)
  return data
}

// Maps Graph API errors to PublishError. An invalid token or revoked permission means reconnecting,
// rate limits and 5xx are retried, the rest (bad parameters, rejected video) is permanent.
export function metaPublishError(status: number, body: MetaErrorBody, fallback?: string, platform: 'facebook' | 'instagram' = 'facebook'): PublishError {
  const e = body?.error
  const code = e?.code ?? null
  const message = (e?.message ?? fallback ?? `HTTP ${status}`).slice(0, 300)
  const name = platform === 'instagram' ? 'Instagram' : 'Facebook'
  if (code === 190 || code === 10 || (code !== null && code >= 200 && code < 300)) return new PublishError('channel_reauth_required', `Akun ${name} perlu dihubungkan ulang: ${message}`.slice(0, 300), true).withDetail({ status, body })
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80001 || code === 80002 || code === 80004) return new PublishError(`${platform}_rate_limited`, message, false).withDetail({ status, body })
  if (status >= 500 || e?.is_transient || code === 1 || code === 2) return new PublishError(`${platform}_temporary`, message, false).withDetail({ status, body })
  if (code === 368) return new PublishError(`${platform}_blocked`, message, true).withDetail({ status, body })
  return new PublishError(`${platform}_error`, message, status === 0 ? false : true).withDetail({ status, body })
}

export function sizedBody(stream: ReadableStream<Uint8Array>, length: number): ReadableStream<Uint8Array> {
  const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream
  if (!Fixed) return stream
  const fixed = new Fixed(length)
  stream.pipeTo(fixed.writable).catch(() => {})
  return fixed.readable
}

async function call(doFetch: FetchLike, url: string, init: RequestInit & { duplex?: 'half' }): Promise<Response> {
  try {
    return await doFetch(url, { ...init, redirect: 'manual' })
  }
  catch (err) {
    throw new PublishError('facebook_unreachable', `Tidak bisa menghubungi Facebook: ${err instanceof Error ? err.message : 'fetch failed'}`.slice(0, 300), false)
  }
}
