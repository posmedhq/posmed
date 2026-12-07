// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { StorageDriver } from '../storage/types'
import { queryCreatorInfo, tiktokApi, TiktokError, type FetchLike, type TiktokMode, type TiktokPrivacy } from '../platforms/tiktok'
import { PublishError, type PublishAdapter, type PublishContext, type StepResult } from './types'
import { composeCaption } from './caption'

// TikTok adapter via the Content Posting API (tested Nov 2026, Direct Post guide). PULL_FROM_URL when Posmed has a
// public origin, because TikTok's guidelines ask for it when the file already sits on a server. FILE_UPLOAD when it
// doesn't, or when TikTok hasn't verified the domain yet.
//
// TikTok has no scheduling. Direct Post goes live as soon as processing finishes, so the upload starts right at
// the publish time. Steps:
//   1. Direct Post: check creator_info (privacy options, max duration, interactions disabled on the account).
//   2. init, publish_id and upload_url go into the checkpoint right away. With PULL_FROM_URL TikTok downloads the
//      video itself, so step 3 is skipped.
//   3. Send the video chunk by chunk from storage. If it drops, check the upload status first, then continue
//      from the first chunk not received. Re-init only happens when the upload is incomplete, so there's never
//      a duplicate post.
//   4. Poll the status until PUBLISH_COMPLETE (Direct Post) or SEND_TO_USER_INBOX (inbox, then awaiting_manual).

export interface TiktokDeps {
  fetch?: FetchLike
  token: (ctx: PublishContext) => Promise<string>
  // The storage holding this content's files, from its storage_ref.
  storage: (workspaceId: string, storageRef: string | null) => Promise<StorageDriver>
  mode: (ctx: PublishContext) => Promise<TiktokMode>
  // Limit of 5 pending inbox deliveries per 24 hours per account. null means go ahead, a number is when the next
  // slot opens.
  inboxNextSlot?: (ctx: PublishContext) => Promise<number | null>
  // Signed URL TikTok can pull the video from, on a domain verified in the TikTok developer portal. null means
  // FILE_UPLOAD.
  pullUrl?: (ctx: PublishContext) => Promise<string | null>
}

// Per-content Direct Post settings, chosen by the user with no defaults (TikTok audit requirement).
export interface TiktokSettings {
  caption?: string
  privacy?: TiktokPrivacy
  allowComment?: boolean
  allowDuet?: boolean
  allowStitch?: boolean
  // Promoting your own business, and branded content (paid partnership). Branded content can't be private.
  brandOrganic?: boolean
  brandContent?: boolean
  aigc?: boolean
}

const MB = 1024 * 1024
// Chunks are 5 MB minimum, 64 MB maximum, the last chunk takes the remainder up to 128 MB, at most 1000 chunks.
// Chunks are read into memory, so they're kept small to stay safe on a Worker.
const CHUNK = 10 * MB
const MIN_CHUNK = 5 * MB
const MAX_CHUNK = 64 * MB
const CHUNKS_PER_STEP = 6
const POLL_MS = 30_000
const MAX_POLLS = 40
const LIMIT_RETRY_MS = 60 * 60_000
// Still hitting the daily limit a day past the schedule: treat it as failed instead of deferring forever.
const LIMIT_GIVE_UP_MS = 24 * 60 * 60_000

interface Checkpoint {
  mode?: TiktokMode
  publishId?: string
  uploadUrl?: string
  size?: number
  chunkSize?: number
  chunks?: number
  next?: number
  uploaded?: boolean
  username?: string | null
  polls?: number
  pulled?: boolean
}

export function chunkPlan(size: number): { chunkSize: number, chunks: number } {
  if (size < MIN_CHUNK) return { chunkSize: size, chunks: 1 }
  const chunkSize = Math.min(MAX_CHUNK, Math.max(CHUNK, Math.ceil(size / 1000)))
  return { chunkSize, chunks: Math.max(1, Math.floor(size / chunkSize)) }
}

export function tiktokSettings(content: PublishContext['content']): TiktokSettings {
  if (!content.platformJson) return {}
  try {
    return (JSON.parse(content.platformJson) as { tiktok?: TiktokSettings }).tiktok ?? {}
  }
  catch {
    return {}
  }
}

export function tiktokCaption(content: PublishContext['content']): string {
  const s = tiktokSettings(content)
  return (s.caption ?? composeCaption(content.text, content.hashtags)).trim().slice(0, 2200)
}

export function tiktokAdapter(deps: TiktokDeps): PublishAdapter {
  const doFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init as RequestInit))
  const api = <T>(path: string, token: string, body?: unknown, method: 'GET' | 'POST' = 'POST') =>
    tiktokApi<T>(path, token, { method, body, fetch: doFetch }).catch((err) => {
      throw toPublishError(err)
    })

  return {
    async step(ctx): Promise<StepResult> {
      const { content, target, now } = ctx
      if (!content.videoPath) throw new PublishError('video_missing', 'File video tidak ada di konten ini.', true)
      const cp: Checkpoint = { ...(ctx.checkpoint as Checkpoint | null ?? {}) }
      const token = await deps.token(ctx)
      const mode = cp.mode ?? await deps.mode(ctx)

      if (!cp.publishId) {
        const deferred = (code: string, retryAt: number): StepResult => {
          if (now - target.scheduledAt > LIMIT_GIVE_UP_MS) throw new PublishError(code, 'Batas posting TikTok masih penuh sehari setelah jadwal.', true)
          return { kind: 'continue', checkpoint: {}, delayMs: Math.max(60_000, retryAt - now), notice: { level: 'warn', code: 'tiktok_limit_deferred', data: { retryAt, reason: code } } }
        }
        if (mode === 'inbox' && deps.inboxNextSlot) {
          const slot = await deps.inboxNextSlot(ctx)
          if (slot !== null) return deferred('tiktok_inbox_full', slot)
        }
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        const size = content.videoBytes ?? (await storage.head(content.videoPath))?.size
        if (!size) throw new PublishError('video_missing', 'File video tidak ditemukan di penyimpanan.', true)
        const plan = chunkPlan(size)
        const fileUpload = { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.chunks }
        const videoUrl = deps.pullUrl ? await deps.pullUrl(ctx) : null

        let init: { publish_id?: string, upload_url?: string }
        let pulled = false
        try {
          const post = mode === 'direct' ? await directPostInfo(ctx, token, doFetch) : null
          if (post) cp.username = post.username
          const initWith = (source_info: Record<string, unknown>) => post
            ? tiktokApi<typeof init>('/v2/post/publish/video/init/', token, { body: { post_info: post.info, source_info }, fetch: doFetch })
            : tiktokApi<typeof init>('/v2/post/publish/inbox/video/init/', token, { body: { source_info }, fetch: doFetch })
          if (videoUrl) {
            try {
              init = await initWith({ source: 'PULL_FROM_URL', video_url: videoUrl })
              pulled = true
            }
            catch (err) {
              // Domain not verified in the TikTok portal (yet): send the file ourselves instead.
              if (!(err instanceof TiktokError && err.code === 'url_ownership_unverified')) throw err
              console.warn('[posmed] TikTok PULL_FROM_URL ditolak, domain belum diverifikasi. Pakai FILE_UPLOAD.')
              init = await initWith(fileUpload)
            }
          }
          else {
            init = await initWith(fileUpload)
          }
        }
        catch (err) {
          if (err instanceof TiktokError && (err.code === 'spam_risk_too_many_posts' || err.code === 'reached_active_user_cap')) return deferred(`tiktok_${err.code}`, now + LIMIT_RETRY_MS)
          if (err instanceof TiktokError && err.code === 'rate_limit_exceeded') return { kind: 'continue', checkpoint: {}, delayMs: 60_000 }
          throw toPublishError(err)
        }
        if (!init.publish_id || (!pulled && !init.upload_url)) throw new PublishError('tiktok_no_publish_id', 'TikTok tidak mengembalikan publish_id.', false)
        Object.assign(cp, pulled
          ? { mode, publishId: init.publish_id, pulled: true, uploaded: true }
          : { mode, publishId: init.publish_id, uploadUrl: init.upload_url, size, chunkSize: plan.chunkSize, chunks: plan.chunks, next: 0 })
        await ctx.saveCheckpoint({ ...cp })
      }

      if (!cp.uploaded) {
        // Resuming after a drop: which chunks were received comes from the status, not just the checkpoint.
        if (ctx.checkpoint && (ctx.checkpoint as Checkpoint).publishId) {
          const st = await api<StatusData>('/v2/post/publish/status/fetch/', token, { publish_id: cp.publishId })
          if (st.status !== 'PROCESSING_UPLOAD' || (st.uploaded_bytes ?? 0) >= cp.size!) cp.uploaded = true
          else cp.next = Math.max(cp.next ?? 0, Math.min(cp.chunks! - 1, Math.floor((st.uploaded_bytes ?? 0) / cp.chunkSize!)))
        }
        const storage = await deps.storage(target.workspaceId, content.storageRef)
        for (let i = 0; i < CHUNKS_PER_STEP && !cp.uploaded; i++) {
          const index = cp.next ?? 0
          const start = index * cp.chunkSize!
          const end = index === cp.chunks! - 1 ? cp.size! - 1 : start + cp.chunkSize! - 1
          const res = await put(doFetch, cp.uploadUrl!, await storage.getRange(content.videoPath, start, end - start + 1), start, end, cp.size!, content.mime ?? 'video/mp4')
          if (res.status === 403) {
            // upload_url expired. The upload is incomplete (checked above), so it's safe to start over.
            await ctx.saveCheckpoint({})
            throw new PublishError('tiktok_upload_expired', 'Alamat upload TikTok kedaluwarsa, upload diulang dari awal.', false)
          }
          if (res.status !== 201 && res.status !== 206) {
            throw new PublishError(res.status >= 500 ? 'tiktok_temporary' : 'tiktok_upload_failed', `Upload ke TikTok gagal: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`.trim(), res.status < 500 && res.status !== 429)
          }
          cp.next = index + 1
          if (res.status === 201 || cp.next >= cp.chunks!) cp.uploaded = true
          await ctx.saveCheckpoint({ ...cp })
        }
        if (!cp.uploaded) return { kind: 'continue', checkpoint: { ...cp }, delayMs: 1000 }
      }

      const st = await api<StatusData>('/v2/post/publish/status/fetch/', token, { publish_id: cp.publishId })
      if (st.status === 'FAILED') throw failedError(st.fail_reason)
      if (st.status === 'SEND_TO_USER_INBOX' && cp.mode === 'inbox') return { kind: 'awaiting_manual', caption: tiktokCaption(content) || null }
      if (st.status !== 'PUBLISH_COMPLETE') {
        cp.polls = (cp.polls ?? 0) + 1
        if (cp.polls > MAX_POLLS) throw new PublishError('tiktok_processing_timeout', 'TikTok belum selesai memproses video setelah 20 menit.', false)
        return { kind: 'continue', checkpoint: { ...cp }, delayMs: POLL_MS }
      }
      // A public post ID only exists after moderation passes and privacy is public. Private videos still appear on
      // the profile, but without an ID or link.
      const postId = st.publicaly_available_post_id?.[0] ? String(st.publicaly_available_post_id[0]) : null
      const user = cp.username?.replace(/^@/, '')
      return {
        kind: 'published',
        postId: postId ?? cp.publishId!,
        postUrl: postId && user ? `https://www.tiktok.com/@${user}/video/${postId}` : null,
        ...(content.coverPath ? { warning: { code: 'tiktok_cover_first_frame', message: 'TikTok memakai frame pertama video sebagai cover. Ganti cover di aplikasi TikTok kalau perlu.' } } : {}),
      }
    },
  }
}

// Checks inbox deliveries waiting for the Post tap. Returns the post if TikTok has reported PUBLISH_COMPLETE,
// null otherwise. We haven't confirmed TikTok reports this for inbox deliveries, so it's only a shortcut: the
// account owner can still mark it themselves.
export async function tiktokInboxPost(token: string, publishId: string, username: string | null, doFetch: FetchLike = (u, i) => fetch(u, i as RequestInit)): Promise<{ postId: string, postUrl: string | null } | null> {
  const st = await tiktokApi<StatusData>('/v2/post/publish/status/fetch/', token, { body: { publish_id: publishId }, fetch: doFetch })
  if (st.status !== 'PUBLISH_COMPLETE') return null
  const postId = st.publicaly_available_post_id?.[0] ? String(st.publicaly_available_post_id[0]) : null
  const user = username?.replace(/^@/, '')
  return { postId: postId ?? publishId, postUrl: postId && user ? `https://www.tiktok.com/@${user}/video/${postId}` : null }
}

interface StatusData { status?: string, fail_reason?: string, publicaly_available_post_id?: (number | string)[], uploaded_bytes?: number }

// Direct Post post_info. Every choice comes from the user. Anything disabled on the account is disabled here too.
async function directPostInfo(ctx: PublishContext, token: string, doFetch: FetchLike) {
  const s = tiktokSettings(ctx.content)
  if (!s.privacy) throw new PublishError('tiktok_privacy_required', 'Privasi TikTok belum dipilih. Pilih privasi di konten ini lalu kirim ulang.', true)
  if (s.brandContent && s.privacy === 'SELF_ONLY') throw new PublishError('tiktok_branded_private', 'Konten bermerek di TikTok tidak boleh private.', true)
  const creator = await queryCreatorInfo(token, doFetch)
  if (!creator.privacyOptions.includes(s.privacy)) {
    throw new PublishError('tiktok_privacy_unavailable', `Privasi ${s.privacy} tidak tersedia di akun ini. Pilihan: ${creator.privacyOptions.join(', ') || '-'}.`, true)
  }
  if (creator.maxDurationSec && (ctx.content.durationSec ?? 0) > creator.maxDurationSec) {
    throw new PublishError('tiktok_too_long', `Video lebih panjang dari batas akun ini (${creator.maxDurationSec} detik).`, true)
  }
  return {
    username: creator.username,
    info: {
      title: tiktokCaption(ctx.content),
      privacy_level: s.privacy,
      disable_comment: creator.commentDisabled || !s.allowComment,
      disable_duet: creator.duetDisabled || !s.allowDuet,
      disable_stitch: creator.stitchDisabled || !s.allowStitch,
      brand_content_toggle: !!s.brandContent,
      brand_organic_toggle: !!s.brandOrganic,
      ...(s.aigc ? { is_aigc: true } : {}),
    },
  }
}

async function put(doFetch: FetchLike, url: string, data: Uint8Array, start: number, end: number, size: number, mime: string): Promise<Response> {
  try {
    return await doFetch(url, {
      method: 'PUT',
      headers: { 'content-type': mime, 'content-length': String(data.byteLength), 'content-range': `bytes ${start}-${end}/${size}` },
      body: data as Uint8Array<ArrayBuffer>,
    })
  }
  catch (err) {
    throw new PublishError('tiktok_unreachable', `Tidak bisa menghubungi TikTok: ${err instanceof Error ? err.message : 'fetch failed'}`.slice(0, 300), false)
  }
}

// fail_reason from the status. internal can be retried from scratch, the rest is TikTok's verdict on the video or
// account.
function failedError(reason: string | undefined): PublishError {
  return failedErrorOf(reason).withDetail({ status: 'FAILED', fail_reason: reason ?? null })
}

function failedErrorOf(reason: string | undefined): PublishError {
  switch (reason) {
    case 'internal': return new PublishError('tiktok_temporary', 'TikTok gagal memproses video karena gangguan internal.', false)
    // PULL_FROM_URL: TikTok couldn't download from our URL (timeout, our server busy). Retrying starts over.
    case 'video_pull_failed': return new PublishError('tiktok_temporary', 'TikTok gagal mengambil video dari Posmed.', false)
    case 'auth_removed': return new PublishError('channel_reauth_required', 'Izin Posmed di akun TikTok ini sudah dicabut.', true)
    case 'spam_risk_too_many_posts': return new PublishError('tiktok_spam_risk_too_many_posts', 'Akun TikTok ini sudah mencapai batas posting harian.', true)
    case 'spam_risk_user_banned_from_posting': return new PublishError('tiktok_banned', 'Akun TikTok ini sedang diblokir dari posting.', true)
    case 'file_format_check_failed':
    case 'duration_check_failed':
    case 'frame_rate_check_failed':
    case 'picture_size_check_failed':
      return new PublishError('tiktok_video_rejected', `TikTok menolak video: ${reason}.`, true)
    default: return new PublishError('tiktok_failed', `TikTok gagal memposting video: ${reason ?? 'tanpa alasan'}.`, true)
  }
}

// Maps TikTok API errors to PublishError. An invalid token or permission means reconnecting.
export function toPublishError(err: unknown): PublishError {
  if (err instanceof PublishError) return err
  if (err instanceof TiktokError) return tiktokErrorOf(err).withDetail({ status: err.status, code: err.code, message: err.message })
  return new PublishError('tiktok_unreachable', `Tidak bisa menghubungi TikTok: ${err instanceof Error ? err.message : 'fetch failed'}`.slice(0, 300), false)
}

function tiktokErrorOf(err: TiktokError): PublishError {
  if (err.reauth) return new PublishError('channel_reauth_required', `Akun TikTok perlu dihubungkan ulang: ${err.message}`.slice(0, 300), true)
  if (err.code === 'unaudited_client_can_only_post_to_private_accounts') {
    return new PublishError('tiktok_unaudited', 'App TikTok belum lolos audit, jadi hanya bisa posting ke akun private dengan privasi Hanya saya.', true)
  }
  if (err.code === 'privacy_level_option_mismatch') return new PublishError('tiktok_privacy_unavailable', err.message, true)
  if (err.code === 'spam_risk_user_banned_from_posting') return new PublishError('tiktok_banned', err.message, true)
  if (err.code === 'rate_limit_exceeded' || err.status >= 500) return new PublishError('tiktok_temporary', err.message, false)
  return new PublishError('tiktok_error', `${err.code}: ${err.message}`.slice(0, 300), true)
}
