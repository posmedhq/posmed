// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { StorageDriver } from '../storage/types'
import type { Platform } from '../media/mp4'
import { META_GRAPH_VERSION } from '../platforms/meta'
import { metaPublishError, sizedBody, type MetaErrorBody } from './facebook'
import { PublishError, type PublishAdapter, type PublishContext, type StepResult } from './types'
import { composeCaption } from './caption'
import { parsePhotos } from '../../shared/photos'

// Instagram Reels adapter via resumable containers (tested Nov 2026), plus feed photos and carousels.
//
// Photos can't be uploaded directly like video: Instagram downloads them from image_url, so we need a read URL
// from the bucket. A carousel is built from one container per photo (is_carousel_item), then one CAROUSEL
// container. Once the container is ready, steps 4 and 5 below are the same as for Reels.
//
// Instagram has no scheduling in its API, so the worker itself hits publish right at the scheduled time. The job
// runs 30 minutes early so upload and processing finish before then. Steps:
//   1. Check the remaining publish allowance from content_publishing_limit. Used up: defer an hour and check again.
//   2. Create a REELS container with upload_type=resumable. Cover via cover_url from a temporary bucket read URL.
//      Local disk has no public URL, so the cover is skipped with a warning.
//   3. Stream the video from storage to rupload.facebook.com, no public URL needed. A dropped upload is retried
//      with a new container, because containers are cheap (400 per 24 hours) and the upload offset can't be queried.
//   4. Poll status_code at most once a minute until FINISHED.
//   5. Wait for the publish time, then media_publish. Publish is marked before sending. If the response is lost,
//      the next step checks the container: PUBLISHED means it's live, so it isn't sent again.

export type FetchLike = (url: string, init: RequestInit & { duplex?: 'half' }) => Promise<Response>

export interface InstagramDeps {
  fetch?: FetchLike
  token: (ctx: PublishContext) => Promise<string>
  // The storage holding this content's files, from its storage_ref.
  storage: (workspaceId: string, storageRef: string | null) => Promise<StorageDriver>
  // Signed Posmed URL for a file on server disk. null if Posmed isn't publicly reachable.
  signedUrl?: (key: string) => Promise<string | null>
}

const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`
const POLL_MS = 60_000
const MAX_POLLS = 30
const LIMIT_RETRY_MS = 60 * 60_000
// Meta has to be able to download the cover URL while the container is processing.
const COVER_URL_TTL = 6 * 60 * 60

interface Checkpoint {
  // Carousel: container ID per photo, created one at a time and then combined in the CAROUSEL container.
  children?: string[]
  containerId?: string
  uri?: string
  uploaded?: boolean
  polls?: number
  ready?: boolean
  // When publish was sent. Used to find the media if the response got lost.
  publishingAt?: number
  mediaId?: string
  warning?: { code: string, message: string }
}

export function instagramAdapter(deps: InstagramDeps): PublishAdapter {
  const doFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init as RequestInit))

  return {
    async step(ctx): Promise<StepResult> {
      const { content, target, channel, now } = ctx
      const photos = content.kind === 'photo' || content.kind === 'carousel' ? parsePhotos(content.mediaJson) : null
      // Story: no caption. Video uses the same resumable upload as Reels, photos use the original so 9:16
      // shows in full (the 4:5 to 1.91:1 ratio limit only applies to feed).
      const story = target.format === 'story'
      if (photos && (!photos.length || (!story && photos.some(p => !p.ig)))) throw new PublishError('photo_missing', 'Foto untuk Instagram tidak ada di konten ini.', true)
      if (!photos && !content.videoPath) throw new PublishError('video_missing', 'File video tidak ada di konten ini.', true)
      let cp: Checkpoint = { ...(ctx.checkpoint as Checkpoint | null ?? {}) }
      const token = await deps.token(ctx)
      const igId = channel.externalId
      const get = <T>(path: string, fields: string) => graph<T>(doFetch, `${GRAPH}/${path}?fields=${fields}&access_token=${encodeURIComponent(token)}`, 'GET')

      // The previous upload dropped: abandon the old container and start with a new one.
      if (cp.containerId && !cp.uploaded) cp = { ...(cp.warning ? { warning: cp.warning } : {}) }

      if (!cp.containerId) {
        const limit = await get<{ data?: { quota_usage?: number, config?: { quota_total?: number } }[] }>(`${igId}/content_publishing_limit`, 'quota_usage,config')
        const usage = limit.data?.[0]
        if (usage?.config?.quota_total && (usage.quota_usage ?? 0) >= usage.config.quota_total) {
          return { kind: 'continue', checkpoint: { ...cp }, delayMs: LIMIT_RETRY_MS, notice: { level: 'warn', code: 'instagram_limit_deferred', data: { usage: usage.quota_usage, total: usage.config.quota_total } } }
        }
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        if (photos) {
          const urlOf = async (key: string) => {
            const url = await storage.presignGet(key, COVER_URL_TTL) ?? await deps.signedUrl?.(key) ?? null
            if (!url) throw new PublishError('instagram_photo_needs_url', 'Foto Instagram diunduh Instagram dari URL. Pakai penyimpanan bucket, atau isi POSMED_PUBLIC_URL dengan alamat HTTPS publik Posmed.', true)
            return url
          }
          const caption = reelCaption(content)
          let created: { id?: string }
          if (story) {
            created = await graph<{ id?: string }>(doFetch, `${GRAPH}/${igId}/media`, 'POST', new URLSearchParams({ media_type: 'STORIES', image_url: await urlOf(photos[0]!.key), access_token: token }))
          }
          else if (photos.length === 1) {
            created = await graph<{ id?: string }>(doFetch, `${GRAPH}/${igId}/media`, 'POST', new URLSearchParams({ image_url: await urlOf(photos[0]!.ig!.key), caption, access_token: token }))
          }
          else {
            cp.children ??= []
            for (let i = cp.children.length; i < photos.length; i++) {
              const child = await graph<{ id?: string }>(doFetch, `${GRAPH}/${igId}/media`, 'POST', new URLSearchParams({ image_url: await urlOf(photos[i]!.ig!.key), is_carousel_item: 'true', access_token: token }))
              if (!child.id) throw new PublishError('instagram_no_container', 'Instagram tidak mengembalikan ID container foto.', false)
              cp.children.push(child.id)
              await ctx.saveCheckpoint({ ...cp })
            }
            created = await graph<{ id?: string }>(doFetch, `${GRAPH}/${igId}/media`, 'POST', new URLSearchParams({ media_type: 'CAROUSEL', children: cp.children.join(','), caption, access_token: token }))
          }
          if (!created.id) throw new PublishError('instagram_no_container', 'Instagram tidak mengembalikan ID container.', false)
          // Photos have no upload step, so they're marked uploaded right away.
          cp.containerId = created.id
          cp.uploaded = true
          await ctx.saveCheckpoint({ ...cp })
        }
      }

      if (!cp.containerId) {
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        let coverUrl: string | null = null
        if (content.coverPath && !story) {
          coverUrl = await storage.presignGet(content.coverPath, COVER_URL_TTL)
          if (!coverUrl) cp.warning = { code: 'instagram_cover_local', message: 'Cover tidak dipasang di Instagram, karena penyimpanan disk server tidak punya URL publik yang bisa diunduh Instagram. Video tetap tayang dengan frame dari video.' }
        }
        const created = await graph<{ id?: string, uri?: string }>(doFetch, `${GRAPH}/${igId}/media`, 'POST', new URLSearchParams(story
          ? { media_type: 'STORIES', upload_type: 'resumable', access_token: token }
          : {
              media_type: 'REELS',
              upload_type: 'resumable',
              caption: reelCaption(content),
              share_to_feed: 'true',
              ...(coverUrl ? { cover_url: coverUrl } : {}),
              access_token: token,
            }))
        if (!created.id) throw new PublishError('instagram_no_container', 'Instagram tidak mengembalikan ID container.', false)
        cp.containerId = created.id
        cp.uri = created.uri ?? `https://rupload.facebook.com/ig-api-upload/${META_GRAPH_VERSION}/${created.id}`
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.uploaded) {
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        const size = content.videoBytes ?? (await storage.head(content.videoPath!))?.size
        if (!size) throw new PublishError('video_missing', 'File video tidak ditemukan di penyimpanan.', true)
        const res = await call(doFetch, cp.uri!, {
          method: 'POST',
          headers: { 'authorization': `OAuth ${token}`, 'offset': '0', 'file_size': String(size), 'content-length': String(size) },
          body: sizedBody(await storage.getRangeStream(content.videoPath!, 0, size), size),
          duplex: 'half',
        })
        const data = await res.json().catch(() => null) as ({ success?: boolean, debug_info?: { message?: string } } & MetaErrorBody) | null
        if (!res.ok || !data?.success) throw metaPublishError(res.status, data, `Upload ke Instagram gagal: ${data?.debug_info?.message ?? `HTTP ${res.status}`}`, 'instagram')
        cp.uploaded = true
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.ready) {
        const st = await get<{ status_code?: string, status?: string }>(cp.containerId!, 'status_code,status')
        if (st.status_code === 'ERROR') throw new PublishError('instagram_processing_failed', `Instagram gagal memproses ${photos ? 'foto' : 'video'}: ${st.status ?? 'ERROR'}`.slice(0, 300), true)
        if (st.status_code === 'EXPIRED') {
          await ctx.saveCheckpoint({})
          throw new PublishError('instagram_container_expired', 'Container Instagram kedaluwarsa, upload diulang.', false)
        }
        if (st.status_code === 'PUBLISHED') cp.ready = true
        else if (st.status_code !== 'FINISHED') {
          cp.polls = (cp.polls ?? 0) + 1
          if (cp.polls > MAX_POLLS) throw new PublishError('instagram_processing_timeout', 'Instagram belum selesai memproses video setelah 30 menit.', false)
          return { kind: 'continue', checkpoint: { ...cp }, delayMs: POLL_MS }
        }
        cp.ready = true
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.mediaId) {
        if (cp.publishingAt) {
          // The previous publish went out but its response was lost. If the container is already PUBLISHED, look up
          // the media.
          const st = await get<{ status_code?: string }>(cp.containerId!, 'status_code')
          if (st.status_code === 'PUBLISHED') {
            cp.mediaId = await findRecentMedia(get, igId, cp.publishingAt)
            if (!cp.mediaId) throw new PublishError('instagram_media_unknown', 'Video sudah tayang di Instagram, tapi ID postingannya belum ditemukan.', false)
          }
        }
        if (!cp.mediaId) {
          // Not publish time yet: wait. The worker hits publish exactly on time, since Instagram can't schedule.
          if (target.scheduledAt - now > 30_000) return { kind: 'continue', checkpoint: { ...cp }, delayMs: target.scheduledAt - now }
          cp.publishingAt = now
          await ctx.saveCheckpoint({ ...cp })
          const pub = await graph<{ id?: string }>(doFetch, `${GRAPH}/${igId}/media_publish`, 'POST', new URLSearchParams({ creation_id: cp.containerId!, access_token: token })).catch(async (err: PublishError) => {
            // Definitely rejected (not a network drop): safe to retry without re-checking.
            if (err.code !== 'instagram_unreachable') {
              delete cp.publishingAt
              await ctx.saveCheckpoint({ ...cp })
            }
            throw err
          })
          if (!pub.id) throw new PublishError('instagram_no_media_id', 'Instagram tidak mengembalikan ID postingan.', false)
          cp.mediaId = pub.id
        }
        await ctx.saveCheckpoint({ ...cp })
      }

      const media = await get<{ permalink?: string }>(cp.mediaId, 'permalink').catch(() => null)
      return {
        kind: 'published',
        postId: cp.mediaId,
        postUrl: media?.permalink ?? null,
        ...(cp.warning ? { warning: cp.warning } : {}),
      }
    },
  }
}

// Instagram captions max out at 2,200 characters: the Instagram-specific text if any, otherwise main text plus
// hashtags.
export function reelCaption(content: PublishContext['content']): string {
  const platformText = content.platformJson ? (JSON.parse(content.platformJson) as Partial<Record<Platform, { title?: string, caption?: string }>>).instagram : undefined
  return (platformText?.caption ?? composeCaption(content.text, content.hashtags)).trim().slice(0, 2200)
}

// Latest media created since publish was sent, for a publish whose response got lost.
async function findRecentMedia(get: <T>(path: string, fields: string) => Promise<T>, igId: string, since: number): Promise<string | undefined> {
  const list = await get<{ data?: { id: string, timestamp?: string }[] }>(`${igId}/media`, 'id,timestamp')
  return list.data?.find(m => m.timestamp && Date.parse(m.timestamp) >= since - 120_000)?.id
}

async function graph<T>(doFetch: FetchLike, url: string, method: string, body?: URLSearchParams): Promise<T> {
  const res = await call(doFetch, url, { method, ...(body ? { body } : {}) })
  const data = await res.json().catch(() => null) as (T & MetaErrorBody) | null
  if (!res.ok || !data || data.error) throw metaPublishError(res.status, data, undefined, 'instagram')
  return data
}

async function call(doFetch: FetchLike, url: string, init: RequestInit & { duplex?: 'half' }): Promise<Response> {
  try {
    return await doFetch(url, { ...init, redirect: 'manual' })
  }
  catch (err) {
    throw new PublishError('instagram_unreachable', `Tidak bisa menghubungi Instagram: ${err instanceof Error ? err.message : 'fetch failed'}`.slice(0, 300), false)
  }
}
