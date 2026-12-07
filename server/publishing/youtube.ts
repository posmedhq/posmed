// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { StorageDriver } from '../storage/types'
import type { Platform } from '../media/mp4'
import { PublishError, type PublishAdapter, type PublishContext, type StepResult } from './types'
import { YOUTUBE_UNITS } from './quota'
import { composeCaption } from './caption'

// YouTube adapter: resumable videos.insert upload, read from storage in large chunks and streamed, with publishAt
// so YouTube itself publishes right at the scheduled time (tested Nov 2026).
//
// Steps (one step = one job per tick):
//   1. Reserve today's upload allowance. Used up: defer until the 00:00 Pacific reset.
//   2. Create the upload session, the session URI goes into the checkpoint right away.
//   3. Send a few chunks. Not done: continue on the next tick with the offset from the checkpoint.
//   4. If there's a cover: wait for processing to finish, then thumbnails.set. A rejection (for example the channel
//      hasn't done phone verification) doesn't cancel the publish, it's only a warning.
//   5. Done: the video ID becomes platform_post_id, the Shorts link becomes platform_post_url.
// A step carrying a session from before always asks YouTube for the offset first, so an interrupted upload
// resumes from the last byte received, with no new session or video.

export type FetchLike = (url: string, init: RequestInit & { duplex?: 'half' }) => Promise<Response>

export interface YouTubeDeps {
  fetch?: FetchLike
  accessToken: (ctx: PublishContext) => Promise<string>
  // The storage holding this content's files, from its storage_ref.
  storage: (workspaceId: string, storageRef: string | null) => Promise<StorageDriver>
  quota: {
    // Project key (Google app client ID), quota is counted per project.
    project: (workspaceId: string) => Promise<string>
    reserve: (project: string, now: number) => Promise<boolean>
    exhausted: (project: string, now: number) => Promise<void>
    // Units outside the upload: videos.list and thumbnails.set.
    addUnits: (project: string, units: number, now: number) => Promise<void>
    resetAt: (now: number) => number
  }
  // Multiple of 256 KiB. 64 MiB keeps CPU and subrequests low on Workers (measured on Workers).
  chunkSize?: number
  // Chunks per step, so one tick stays under the Workers Free subrequest limit (50).
  chunksPerStep?: number
}

export const YOUTUBE_CHUNK = 64 * 1024 * 1024
const CHUNKS_PER_STEP = 4
// publishAt is only used when the schedule is far enough off. Closer than this, the video goes public right away.
const PUBLISH_AT_MIN_MS = 5 * 60_000
const INIT_URL = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'
const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos'
const THUMBNAIL_URL = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set'
// Waits for processing to finish before setting the cover: checked every minute, for about 15 minutes at most.
const THUMB_MAX_CHECKS = 15
const THUMB_MAX_TRIES = 3

interface Checkpoint {
  session?: string
  size?: number
  offset?: number
  publishAt?: number | null
  videoId?: string
  // Cover stage: how many times processing status was checked, how many set attempts were made, and the final result.
  thumbChecks?: number
  thumbTries?: number
  thumbDone?: boolean
  warning?: { code: string, message: string }
}

export function youtubeAdapter(deps: YouTubeDeps): PublishAdapter {
  const doFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init as RequestInit))
  const chunkSize = deps.chunkSize ?? YOUTUBE_CHUNK
  const perStep = deps.chunksPerStep ?? CHUNKS_PER_STEP

  return {
    async step(ctx): Promise<StepResult> {
      const { content, target, now } = ctx
      if (!content.videoPath) throw new PublishError('video_missing', 'File video tidak ada di konten ini.', true)
      let cp: Checkpoint = { ...(ctx.checkpoint as Checkpoint | null ?? {}) }
      const token = await deps.accessToken(ctx)
      const auth = { authorization: `Bearer ${token}` }

      if (cp.session && !cp.videoId) {
        // Resuming from a previous step or attempt: ask YouTube how many bytes it has received.
        const res = await call(doFetch, cp.session, { method: 'PUT', headers: { ...auth, 'content-range': `bytes */${cp.size}`, 'content-length': '0' } })
        const resumed = await readProgress(res)
        if (resumed === 'expired') cp = {}
        else if (typeof resumed === 'string') cp.videoId = resumed
        else cp.offset = resumed
      }

      if (!cp.session) {
        const project = await deps.quota.project(target.workspaceId)
        if (!await deps.quota.reserve(project, now)) return deferForQuota(deps, cp, now, 'posmed')
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        const size = content.videoBytes ?? (await storage.head(content.videoPath))?.size
        if (!size) throw new PublishError('video_missing', 'File video tidak ditemukan di penyimpanan.', true)
        const publishAt = youtubePrivacy(content) === 'public' && target.scheduledAt - now >= PUBLISH_AT_MIN_MS ? target.scheduledAt : null
        const res = await call(doFetch, INIT_URL, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(size), 'x-upload-content-type': content.mime ?? 'video/mp4' },
          body: JSON.stringify(videoResource(content, publishAt)),
        })
        if (!res.ok) {
          const err = await youtubeError(res)
          if (err.code === 'youtube_quota') {
            await deps.quota.exhausted(project, now)
            return deferForQuota(deps, cp, now, 'youtube')
          }
          throw err
        }
        const session = res.headers.get('location')
        if (!session) throw new PublishError('youtube_no_session', 'YouTube tidak mengembalikan alamat sesi upload.', false)
        cp = { session, size, offset: 0, publishAt }
        // Saved right now: if this step fails midway, the next attempt uses the same session.
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.videoId) {
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        for (let i = 0; i < perStep && !cp.videoId; i++) {
          const offset = cp.offset ?? 0
          const length = Math.min(chunkSize, cp.size! - offset)
          const body = sizedBody(await storage.getRangeStream(content.videoPath, offset, length), length)
          const res = await call(doFetch, cp.session!, {
            method: 'PUT',
            headers: { ...auth, 'content-length': String(length), 'content-range': `bytes ${offset}-${offset + length - 1}/${cp.size}` },
            body,
            duplex: 'half',
          })
          const progress = await readProgress(res)
          if (progress === 'expired') {
            await ctx.saveCheckpoint({})
            throw new PublishError('youtube_session_expired', 'Sesi upload YouTube kedaluwarsa, upload diulang dari awal.', false)
          }
          if (typeof progress === 'string') cp.videoId = progress
          else cp.offset = progress
          await ctx.saveCheckpoint({ ...cp })
        }
        if (!cp.videoId) return { kind: 'continue', checkpoint: { ...cp }, delayMs: 1000 }
      }

      if (content.coverPath && !cp.thumbDone) {
        const project = await deps.quota.project(target.workspaceId)
        const wait = await thumbnailStep(doFetch, deps, cp, { auth, project, coverPath: content.coverPath, workspaceId: target.workspaceId, storageRef: content.storageRef, now })
        await ctx.saveCheckpoint({ ...cp })
        if (wait) return { kind: 'continue', checkpoint: { ...cp }, delayMs: 60_000 }
      }

      return {
        kind: 'published',
        postId: cp.videoId,
        ...(cp.warning ? { warning: cp.warning } : {}),
        postUrl: `https://www.youtube.com/shorts/${cp.videoId}`,
        ...(cp.publishAt ? { publishedAt: cp.publishAt } : {}),
      }
    },
  }
}

// One step of the cover stage. true means wait and try again on the next tick.
async function thumbnailStep(doFetch: FetchLike, deps: YouTubeDeps, cp: Checkpoint, o: { auth: Record<string, string>, project: string, coverPath: string, workspaceId: string, storageRef: string | null, now: number }): Promise<boolean> {
  const done = (warning?: { code: string, message: string }) => {
    cp.thumbDone = true
    if (warning) cp.warning = warning
    return false
  }
  // A cover can only be set after YouTube finishes processing the video.
  if ((cp.thumbChecks ?? 0) < THUMB_MAX_CHECKS) {
    const res = await call(doFetch, `${VIDEOS_URL}?part=processingDetails&id=${encodeURIComponent(cp.videoId!)}`, { headers: o.auth })
    await deps.quota.addUnits(o.project, YOUTUBE_UNITS.list, o.now)
    cp.thumbChecks = (cp.thumbChecks ?? 0) + 1
    if (res.ok) {
      const data = await res.json().catch(() => null) as { items?: { processingDetails?: { processingStatus?: string } }[] } | null
      const status = data?.items?.[0]?.processingDetails?.processingStatus
      if (status === 'failed' || status === 'terminated') return done({ code: 'youtube_processing_failed', message: 'YouTube gagal memproses video, cover tidak dipasang.' })
      if (status !== 'succeeded') return true
    }
    else if (res.status >= 500) return true
  }

  const storage = await deps.storage(o.workspaceId, o.storageRef)
  const file = await storage.get(o.coverPath)
  if (!file) return done({ code: 'cover_missing', message: 'File cover tidak ditemukan di penyimpanan, cover tidak dipasang.' })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const res = await call(doFetch, `${THUMBNAIL_URL}?videoId=${encodeURIComponent(cp.videoId!)}&uploadType=media`, {
    method: 'POST',
    headers: { ...o.auth, 'content-type': o.coverPath.endsWith('.png') ? 'image/png' : 'image/jpeg', 'content-length': String(bytes.length) },
    body: bytes,
  }).catch(() => null)
  await deps.quota.addUnits(o.project, YOUTUBE_UNITS.thumbnail, o.now)
  if (res?.ok) return done()
  if (res && res.status < 500 && res.status !== 429) {
    const err = await youtubeError(res)
    if (res.status === 403) return done({ code: 'youtube_thumbnail_forbidden', message: 'YouTube menolak cover. Channel perlu verifikasi nomor HP di YouTube agar bisa memakai cover sendiri. Video tetap tayang dengan frame dari video.' })
    return done({ code: 'youtube_thumbnail_rejected', message: `Cover ditolak YouTube, video tetap tayang. ${err.message}`.slice(0, 300) })
  }
  cp.thumbTries = (cp.thumbTries ?? 0) + 1
  if (cp.thumbTries < THUMB_MAX_TRIES) return true
  return done({ code: 'youtube_thumbnail_failed', message: 'Cover gagal dipasang karena YouTube sedang bermasalah. Video tetap tayang.' })
}

function deferForQuota(deps: YouTubeDeps, cp: Checkpoint, now: number, by: 'posmed' | 'youtube'): StepResult {
  const resetAt = deps.quota.resetAt(now)
  return {
    kind: 'continue',
    checkpoint: { ...cp },
    // A bit past the reset time, so we're not right on the day boundary.
    delayMs: Math.max(60_000, resetAt - now + 2 * 60_000),
    notice: { level: 'warn', code: 'youtube_quota_deferred', data: { by, resetAt } },
  }
}

// Visibility chosen for the content, public when none was picked.
export function youtubePrivacy(content: PublishContext['content']): 'public' | 'unlisted' | 'private' {
  const stored = content.platformJson ? (JSON.parse(content.platformJson) as { youtube?: { privacy?: string } }).youtube?.privacy : undefined
  return stored === 'unlisted' || stored === 'private' ? stored : 'public'
}

// Video snippet and status. YouTube titles max out at 100 characters and can't contain < or >. A public video
// with a far enough schedule is uploaded private and YouTube flips it at publishAt. Unlisted and private keep
// their visibility, YouTube doesn't schedule those.
export function videoResource(content: PublishContext['content'], publishAt: number | null) {
  const platformText = content.platformJson ? (JSON.parse(content.platformJson) as Partial<Record<Platform, { title?: string, caption?: string }>>).youtube : undefined
  const clean = (s: string) => s.replace(/[<>]/g, '').trim()
  const title = clean(platformText?.title ?? content.title ?? content.text?.split('\n')[0] ?? '').slice(0, 100) || 'Video'
  const description = clean(platformText?.caption ?? composeCaption(content.text, content.hashtags)).slice(0, 5000)
  return {
    snippet: { title, description, categoryId: '22' },
    status: {
      privacyStatus: publishAt ? 'private' : youtubePrivacy(content),
      ...(publishAt ? { publishAt: new Date(publishAt).toISOString() } : {}),
      selfDeclaredMadeForKids: false,
    },
  }
}

// Workers needs FixedLengthStream so the request carries Content-Length, Node is fine with a plain stream and
// duplex half.
function sizedBody(stream: ReadableStream<Uint8Array>, length: number): ReadableStream<Uint8Array> {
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
    throw new PublishError('youtube_unreachable', `Tidak bisa menghubungi YouTube: ${err instanceof Error ? err.message : 'fetch failed'}`.slice(0, 300), false)
  }
}

// Upload response: 308 means not done yet (Range holds the last byte received), 200/201 carries the video.
// Returns the next offset, the video ID, or 'expired' if the session is no longer valid.
async function readProgress(res: Response): Promise<number | string | 'expired'> {
  if (res.status === 308) {
    const range = res.headers.get('range')
    const end = range ? Number(/bytes=\d+-(\d+)/.exec(range)?.[1]) : Number.NaN
    return Number.isFinite(end) ? end + 1 : 0
  }
  if (res.status === 200 || res.status === 201) {
    const video = await res.json().catch(() => null) as { id?: string } | null
    if (!video?.id) throw new PublishError('youtube_no_video_id', 'Upload selesai tapi YouTube tidak mengembalikan ID video.', false)
    return video.id
  }
  if (res.status === 404 || res.status === 410) return 'expired'
  throw await youtubeError(res)
}

// Maps YouTube Data API errors to PublishError. Quota gets its own code so it can be deferred.
export async function youtubeError(res: Response): Promise<PublishError> {
  const body = await res.json().catch(() => null) as { error?: { message?: string, errors?: { reason?: string }[] } } | null
  // The raw response is kept for the error detail modal.
  return youtubeErrorOf(res.status, body).withDetail({ status: res.status, body })
}

function youtubeErrorOf(status: number, body: { error?: { message?: string, errors?: { reason?: string }[] } } | null): PublishError {
  const reason = body?.error?.errors?.[0]?.reason ?? ''
  const message = (body?.error?.message ?? `HTTP ${status}`).replace(/<[^>]+>/g, '').slice(0, 300)
  if (['quotaExceeded', 'uploadLimitExceeded', 'dailyLimitExceeded'].includes(reason)) return new PublishError('youtube_quota', `Jatah upload YouTube hari ini habis: ${message}`, false)
  if (status === 429 || reason === 'rateLimitExceeded' || status >= 500) return new PublishError('youtube_temporary', `YouTube sedang sibuk: ${message}`, false)
  if (status === 401) return new PublishError('youtube_unauthorized', `Token YouTube ditolak: ${message}`, false)
  if (reason === 'youtubeSignupRequired') return new PublishError('youtube_no_channel', 'Akun Google ini belum punya channel YouTube.', true)
  if (status === 403) return new PublishError('youtube_forbidden', `YouTube menolak upload: ${message}`, true)
  if (status === 400) return new PublishError('youtube_invalid', `Data video ditolak YouTube: ${message}`, true)
  return new PublishError('youtube_error', `YouTube menjawab HTTP ${status}: ${message}`, false)
}
