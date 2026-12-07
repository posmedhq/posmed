// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, eq, inArray } from 'drizzle-orm'
import { brandChannels, brands, channels, contents, jobs, targetEvents, targets, uploads } from '../db/schema'
import type { Db } from '../db/types'
import { batch, isUniqueViolation } from '../db/helpers'
import { ulid } from '../utils/ids'
import { validTime } from '../utils/brands'
import type { Mp4Info, Platform } from '../media/mp4'
import { DEFAULT_SCHEDULE_HORIZON_DAYS, jobRunAt, maxScheduleDate, todayIn, validDate, zonedToUtc } from './time'
import type { TargetRow } from './types'
import { TIKTOK_PRIVACY, type TiktokPrivacy } from '../platforms/tiktok'
import type { TiktokSettings } from './tiktok'
import { parseTargetText, targetTextJson, type TargetText } from './target-text'
import { composeCaption } from './caption'
import { PHOTO_MAX_BYTES, PHOTO_MAX_COUNT, igRatioOk, type PhotoFit, type PhotoItem } from '../../shared/photos'
import { checkPostQuota } from './plan-quota'

// One function to create content and its targets, used by the "Buat video" form and POST /api/v1/ingest,
// so scheduling rules, platform checks and idempotency are the same on both paths.

// Max Instagram Story video length through the API.
export const STORY_MAX_SEC = 60

export const LIMITS = { title: 100, text: 5000, caption: 2200, hashtags: 500, idempotencyKey: 200 }

export const FORMAT_BY_PLATFORM: Record<Platform, TargetRow['format']> = {
  youtube: 'short',
  instagram: 'reels',
  facebook: 'reels',
  tiktok: 'short',
  threads: 'feed',
}

// YouTube visibility. Public goes live at the scheduled time, unlisted and private are uploaded as they are,
// since YouTube only schedules videos that become public.
export const YOUTUBE_PRIVACY = ['public', 'unlisted', 'private'] as const
export type YoutubePrivacy = typeof YOUTUBE_PRIVACY[number]

export interface PlatformText {
  title?: string
  caption?: string
}

// One photo in a photo post or carousel. igUploadId holds the Instagram version (cropped or padded) when the
// photo was adjusted. Empty means the original is used for Instagram too. fit skip leaves Instagram out.
export interface PhotoInput { uploadId: string, igUploadId?: string | null, fit?: PhotoFit }

export interface ContentInput {
  brandId: string
  // Video for a video post. For a photo post, fill photos and leave this empty.
  uploadId?: string | null
  photos?: PhotoInput[] | null
  // Optional cover from /api/uploads/cover. Set on YouTube through thumbnails.set.
  coverUploadId?: string | null
  // Permanent thumbnail from POST /api/uploads/thumb. Optional, a failed thumbnail doesn't fail the content.
  thumbUploadId?: string | null
  title?: string | null
  text?: string | null
  hashtags?: string | null
  // Per-platform text overrides. Empty fields fall back to the main text.
  platformText?: Partial<Record<Platform, PlatformText>>
  // TikTok Direct Post settings, chosen by the user with no defaults. The caption still goes through platformText.
  tiktok?: Omit<TiktokSettings, 'caption'> | null
  youtube?: { privacy?: unknown } | null
  // The TikTok app uses Direct Post, so privacy has to be chosen. From the API without privacy, the TikTok target
  // becomes a draft to be confirmed in the dashboard.
  tiktokDirect?: boolean
  // Publish date in the brand's time zone. Empty means today.
  publishDate?: string | null
  // Per account: on or off, time HH:MM, and text just for that account (title for YouTube, caption). Accounts
  // not mentioned are on with the brand's default time.
  // The story format turns the Instagram target into a Story (video up to 60 seconds or one photo, no caption).
  channels?: Record<string, { enabled?: boolean, time?: string, title?: string | null, caption?: string | null, format?: string | null }>
  status: 'draft' | 'scheduled'
  source: 'manual' | 'api'
  idempotencyKey?: string | null
  createdBy: string | null
  // Posmed is publicly reachable over HTTPS (POSMED_PUBLIC_URL), so Instagram can still fetch photos on server
  // disk through a signed URL.
  publicMedia?: boolean
  // Validation only. Every check runs and the targets that would be created are returned, nothing is saved.
  dryRun?: boolean
}

export interface PlannedTarget { channelId: string, platform: Platform, scheduledAt: number, status: 'draft' | 'scheduled' }

export interface SkippedTarget {
  channelId: string
  platform: Platform
  reasons: { code: string }[]
}

export type CreateContentResult
  = | { ok: true, duplicate: boolean, contentId: string, targetIds: string[], skipped: SkippedTarget[], planned?: PlannedTarget[] }
    | { ok: false, status: number, code: string, fields?: Record<string, string> }

const trimOrNull = (value: unknown, max: number): string | null | undefined => {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text.length > max) return undefined
  return text || null
}

export interface ContentTexts {
  title: string | null
  text: string | null
  hashtags: string | null
  platformText: Partial<Record<Platform, PlatformText>>
  tiktok: Omit<TiktokSettings, 'caption'>
  youtube: { privacy?: YoutubePrivacy }
}

// Validates text and TikTok settings, used when creating and editing content.
export function validateTexts(input: Pick<ContentInput, 'title' | 'text' | 'hashtags' | 'platformText' | 'tiktok' | 'youtube'>, fields: Record<string, string>): ContentTexts {
  const title = trimOrNull(input.title, LIMITS.title)
  const text = trimOrNull(input.text, LIMITS.text)
  const hashtags = trimOrNull(input.hashtags, LIMITS.hashtags)
  if (title === undefined) fields.title = 'too_long_text'
  if (text === undefined) fields.text = 'too_long_text'
  if (hashtags === undefined) fields.hashtags = 'too_long_text'

  const platformText: Partial<Record<Platform, PlatformText>> = {}
  for (const [platform, value] of Object.entries(input.platformText ?? {}) as [Platform, PlatformText][]) {
    const t = trimOrNull(value?.title, LIMITS.title)
    const c = trimOrNull(value?.caption, platform === 'youtube' ? LIMITS.text : LIMITS.caption)
    if (t === undefined) fields[`${platform}.title`] = 'too_long_text'
    if (c === undefined) fields[`${platform}.caption`] = 'too_long_text'
    if (t || c) platformText[platform] = { ...(t ? { title: t } : {}), ...(c ? { caption: c } : {}) }
  }

  const tiktok: Omit<TiktokSettings, 'caption'> = {}
  const tk = input.tiktok
  if (tk && typeof tk === 'object') {
    if (tk.privacy !== undefined && tk.privacy !== null) {
      if ((TIKTOK_PRIVACY as readonly unknown[]).includes(tk.privacy)) tiktok.privacy = tk.privacy as TiktokPrivacy
      else fields['tiktok.privacy'] = 'invalid'
    }
    for (const k of ['allowComment', 'allowDuet', 'allowStitch', 'brandOrganic', 'brandContent', 'aigc'] as const) {
      if (tk[k] === true) tiktok[k] = true
    }
    if (tiktok.brandContent && tiktok.privacy === 'SELF_ONLY') fields['tiktok.privacy'] = 'branded_private'
  }
  const youtube: { privacy?: YoutubePrivacy } = {}
  const yp = input.youtube?.privacy
  if (yp !== undefined && yp !== null) {
    if ((YOUTUBE_PRIVACY as readonly unknown[]).includes(yp)) {
      if (yp !== 'public') youtube.privacy = yp as YoutubePrivacy
    }
    else fields['youtube.privacy'] = 'invalid'
  }
  return { title: title ?? null, text: text ?? null, hashtags: hashtags ?? null, platformText, tiktok, youtube }
}

// Required text per destination account: a title for YouTube and a caption for every platform. Account text,
// then platform text, replaces the main text for that account.
export function requireTexts(texts: ContentTexts, picks: { platform: Platform, own?: TargetText | null }[], fields: Record<string, string>) {
  if (picks.some(p => p.platform === 'youtube' && !(p.own?.title ?? texts.platformText.youtube?.title ?? texts.title))) fields.title ??= 'required'
  if (picks.some(p => !(p.own?.caption ?? texts.platformText[p.platform]?.caption ?? texts.text))) fields.text ??= 'required'
}

const storedText = (json: string | null): TargetText | null => {
  const t = parseTargetText(json)
  return t.title || t.caption ? t : null
}

// Validates the text for one account. undefined means too long (field is set), null means there's none.
function validateTargetText(value: { title?: unknown, caption?: unknown } | null | undefined, platform: Platform, key: string, fields: Record<string, string>): TargetText | null {
  if (!value || typeof value !== 'object') return null
  const t = trimOrNull(value.title, LIMITS.title)
  const c = trimOrNull(value.caption, platform === 'youtube' ? LIMITS.text : LIMITS.caption)
  if (t === undefined) fields[`${key}.title`] = 'too_long_text'
  if (c === undefined) fields[`${key}.caption`] = 'too_long_text'
  const out: TargetText = { ...(t ? { title: t } : {}), ...(c ? { caption: c } : {}) }
  return out.title || out.caption ? out : null
}

export async function createContent(db: Db, workspaceId: string, input: ContentInput, now = Date.now(), horizonDays = DEFAULT_SCHEDULE_HORIZON_DAYS): Promise<CreateContentResult> {
  const fields: Record<string, string> = {}
  const texts = validateTexts(input, fields)
  const { title, text, hashtags, platformText, tiktok, youtube } = texts
  const idempotencyKey = trimOrNull(input.idempotencyKey, LIMITS.idempotencyKey)
  if (idempotencyKey === undefined) fields.idempotencyKey = 'too_long_text'

  // Re-ingesting with the same key returns the existing content instead of creating a duplicate.
  if (idempotencyKey) {
    const existing = await findByKey(db, workspaceId, idempotencyKey)
    if (existing) return existing
  }

  const [brand] = await db.select().from(brands).where(and(eq(brands.id, input.brandId), eq(brands.workspaceId, workspaceId))).limit(1)
  if (!brand) return { ok: false, status: 404, code: 'brand_not_found' }

  const publishDate = input.publishDate ? validDate(input.publishDate) : todayIn(brand.timezone, now)
  if (!publishDate) fields.publishDate = 'invalid_date'
  else if (publishDate < todayIn(brand.timezone, now)) fields.publishDate = 'date_in_past'
  else if (publishDate > maxScheduleDate(brand.timezone, horizonDays, now)) fields.publishDate = 'date_too_far'

  const photoMode = !!input.photos?.length
  const photos = photoMode ? await resolvePhotos(db, workspaceId, input.photos!, fields) : null
  const [upload] = photoMode ? [] : await db.select().from(uploads).where(and(eq(uploads.id, input.uploadId ?? ''), eq(uploads.workspaceId, workspaceId))).limit(1)
  // Covers and videos both live in the uploads table, so the content type is checked too.
  if (!photoMode && (!upload || upload.status !== 'ready' || !upload.contentType.startsWith('video/'))) fields.uploadId = 'upload_not_ready'
  let coverPath: string | null = null
  if (input.coverUploadId) {
    const [cover] = await db.select().from(uploads).where(and(eq(uploads.id, input.coverUploadId), eq(uploads.workspaceId, workspaceId))).limit(1)
    if (!cover || cover.status !== 'ready' || !cover.contentType.startsWith('image/')) fields.coverUploadId = 'cover_not_ready'
    else coverPath = cover.key
  }
  let thumbPath: string | null = null
  if (input.thumbUploadId) {
    const [thumb] = await db.select().from(uploads).where(and(eq(uploads.id, input.thumbUploadId), eq(uploads.workspaceId, workspaceId))).limit(1)
    if (thumb?.status === 'ready' && thumb.contentType === 'image/jpeg') thumbPath = thumb.key
  }

  const linked = await db.select({ channel: channels, defaultTime: brandChannels.defaultTime })
    .from(brandChannels).innerJoin(channels, eq(channels.id, brandChannels.channelId))
    .where(eq(brandChannels.brandId, brand.id)).orderBy(asc(brandChannels.position))
  if (!linked.length) return { ok: false, status: 422, code: 'brand_no_channels' }

  const picked: { channel: typeof channels.$inferSelect, time: string, own: TargetText | null, story: boolean }[] = []
  // The content type is known at this point for the Story rule: a carousel can't be a Story.
  const storyKind = photos ? (photos.items.length > 1 ? 'carousel' : 'photo') : 'video'
  const videoSec = upload?.infoJson ? (JSON.parse(upload.infoJson) as { durationSec?: number }).durationSec ?? 0 : 0
  for (const { channel, defaultTime } of linked) {
    const choice = input.channels?.[channel.id]
    if (choice?.enabled === false) continue
    const time = choice?.time === undefined ? defaultTime : validTime(choice.time)
    if (!time) {
      fields[`channels.${channel.id}`] = 'invalid_time'
      continue
    }
    const own = validateTargetText(choice, channel.platform, `channels.${channel.id}`, fields)
    const story = choice?.format === 'story'
    if (story && channel.platform !== 'instagram') fields[`channels.${channel.id}.format`] = 'story_instagram_only'
    else if (story && storyKind === 'carousel') fields[`channels.${channel.id}.format`] = 'story_single_only'
    else if (story && videoSec > STORY_MAX_SEC) fields[`channels.${channel.id}.format`] = 'story_too_long'
    picked.push({ channel, time, own, story })
  }
  if (!picked.length && !Object.keys(fields).length) fields.channels = 'channels_required'
  // Accounts whose video fails the platform check get skipped later, so they don't count toward required text.
  const checks = photos ? photoChecks(photos.items, photos.driver, !!input.publicMedia) : upload?.checksJson ? JSON.parse(upload.checksJson) as Record<string, { ok: boolean, reasons: { code: string }[] }> : {}
  const passes = (platform: Platform) => checks[platform]?.ok !== false
  // A draft only needs the video. Required text is checked when scheduling, including when the draft is scheduled
  // later.
  // Stories have no caption, so they don't count toward required text.
  if (input.status === 'scheduled') requireTexts(texts, picked.filter(p => passes(p.channel.platform) && !p.story).map(p => ({ platform: p.channel.platform, own: p.own })), fields)
  const tiktokPending = !!input.tiktokDirect && !tiktok.privacy && picked.some(p => p.channel.platform === 'tiktok')
  if (tiktokPending && input.source === 'manual' && input.status === 'scheduled') fields['tiktok.privacy'] ??= 'required'
  if (Object.keys(fields).length) return { ok: false, status: 422, code: 'invalid_input', fields }

  // Accounts whose video fails the platform check get no target and are returned with the reason.
  const skipped: SkippedTarget[] = []
  const accepted = picked.filter(({ channel }) => {
    const check = checks[channel.platform]
    if (check && !check.ok) {
      skipped.push({ channelId: channel.id, platform: channel.platform, reasons: check.reasons })
      return false
    }
    return true
  })
  if (!accepted.length) return { ok: false, status: 422, code: 'no_platform_accepts', fields: { uploadId: 'no_platform_accepts' } }

  const info = upload?.infoJson ? JSON.parse(upload.infoJson) as Mp4Info : null
  const kind = photos ? (photos.items.length > 1 ? 'carousel' as const : 'photo' as const) : 'video' as const
  const contentId = ulid(now)
  const rows = accepted.map(({ channel, time, own, story }) => ({
    id: ulid(now),
    workspaceId,
    contentId,
    channelId: channel.id,
    platform: channel.platform,
    format: story ? 'story' as const : formatFor(channel.platform, kind),
    textJson: targetTextJson(own),
    scheduledAt: zonedToUtc(publishDate!, time, brand.timezone),
    status: tiktokPending && channel.platform === 'tiktok' ? 'draft' as const : input.status,
    createdAt: now,
    updatedAt: now,
  }))
  // Plan quota: only targets that get scheduled now count, drafts are checked when they're scheduled later.
  const quota = await checkPostQuota(db, workspaceId, rows.filter(r => r.status === 'scheduled'))
  if (quota) return { ok: false, status: 403, code: quota.code }
  if (input.dryRun) {
    return { ok: true, duplicate: false, contentId: '', targetIds: [], skipped, planned: rows.map(r => ({ channelId: r.channelId, platform: r.platform, scheduledAt: r.scheduledAt, status: r.status })) }
  }
  const source = input.source === 'api' ? 'ingest' as const : 'manual' as const
  try {
    await batch(db, [
      db.insert(contents).values({
        id: contentId,
        workspaceId,
        brandId: brand.id,
        kind,
        title,
        text,
        hashtags,
        platformJson: platformJsonOf(platformText, tiktok, youtube),
        mediaJson: photos ? JSON.stringify(photos.items) : null,
        storageRef: photos ? photos.driver : upload!.storageDriver,
        videoPath: upload?.key ?? null,
        videoBytes: upload?.sizeBytes ?? null,
        durationSec: info?.durationSec ?? null,
        mime: upload?.contentType ?? (photos ? 'image/jpeg' : null),
        coverPath,
        thumbPath,
        source: input.source,
        idempotencyKey: idempotencyKey ?? null,
        createdBy: input.createdBy,
        createdAt: now,
      }),
      db.insert(targets).values(rows),
      db.insert(targetEvents).values(rows.map(r => ({ id: ulid(now), workspaceId, targetId: r.id, event: 'created' as const, source, toJson: JSON.stringify({ status: r.status, scheduledAt: r.scheduledAt }), actorUserId: input.createdBy, createdAt: now }))),
      // Drafts have no job yet. Scheduled targets get a job at their publish time right away.
      ...(rows.some(r => r.status === 'scheduled') ? [db.insert(jobs).values(rows.filter(r => r.status === 'scheduled').map(r => ({ id: ulid(now), targetId: r.id, runAt: jobRunAt(r.platform, r.scheduledAt, now), state: 'queued' as const, attempt: 1, createdAt: now })))] : []),
    ])
  }
  catch (err) {
    // Two concurrent ingests with the same key: the loser returns the winner's content.
    if (idempotencyKey && isUniqueViolation(err)) {
      const existing = await findByKey(db, workspaceId, idempotencyKey)
      if (existing) return existing
    }
    throw err
  }
  return { ok: true, duplicate: false, contentId, targetIds: rows.map(r => r.id), skipped }
}

// Photo list from the request body (dashboard and API), shaped [{uploadId, igUploadId, fit}]. null for anything but
// an array.
export function parsePhotoInput(value: unknown): PhotoInput[] | null {
  if (!Array.isArray(value) || !value.length) return null
  return value.map((v) => {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const fit = ['original', 'crop', 'pad', 'skip'].includes(String(o.fit)) ? o.fit as PhotoFit : undefined
    return { uploadId: String(o.uploadId ?? o.upload_id ?? ''), igUploadId: typeof (o.igUploadId ?? o.instagram_upload_id) === 'string' ? String(o.igUploadId ?? o.instagram_upload_id) : null, fit }
  })
}

// Target format per platform. A single photo shows as a feed post, more than one as a carousel on Instagram
// and a multi-photo post on Facebook.
function formatFor(platform: Platform, kind: 'video' | 'photo' | 'carousel'): TargetRow['format'] {
  if (kind === 'video') return FORMAT_BY_PLATFORM[platform]
  return platform === 'instagram' && kind === 'carousel' ? 'carousel' : 'feed'
}

// Photos from the uploads table, in input order. The Instagram version's ratio is checked here, so any photo
// that passes is guaranteed to be accepted by Instagram.
async function resolvePhotos(db: Db, workspaceId: string, list: PhotoInput[], fields: Record<string, string>): Promise<{ items: PhotoItem[], driver: string } | null> {
  if (list.length > PHOTO_MAX_COUNT) {
    fields.photos = 'too_many_photos'
    return null
  }
  const ids = [...new Set(list.flatMap(p => [p.uploadId, p.igUploadId].filter((v): v is string => typeof v === 'string' && !!v)))]
  const rows = ids.length ? await db.select().from(uploads).where(and(eq(uploads.workspaceId, workspaceId), inArray(uploads.id, ids))) : []
  const byId = new Map(rows.map(r => [r.id, r]))
  const image = (id: string | null | undefined) => {
    const r = id ? byId.get(id) : undefined
    if (!r || r.status !== 'ready' || r.contentType !== 'image/jpeg') return null
    const dims = r.infoJson ? JSON.parse(r.infoJson) as { width?: number, height?: number } : {}
    return { key: r.key, width: dims.width ?? 0, height: dims.height ?? 0, bytes: r.sizeBytes, driver: r.storageDriver }
  }
  const items: PhotoItem[] = []
  let driver = ''
  list.forEach((p, i) => {
    const original = image(p.uploadId)
    if (!original) {
      fields[`photos.${i}`] = 'photo_not_ready'
      return
    }
    driver ||= original.driver
    const fit: PhotoFit = p.fit === 'skip' ? 'skip' : p.igUploadId ? (p.fit === 'pad' ? 'pad' : 'crop') : 'original'
    const igSource = fit === 'skip' ? null : p.igUploadId ? image(p.igUploadId) : original
    if (fit !== 'skip' && !igSource) fields[`photos.${i}`] = 'photo_not_ready'
    const { driver: _d, ...orig } = original
    items.push({ ...orig, fit, ig: igSource ? { key: igSource.key, width: igSource.width, height: igSource.height, bytes: igSource.bytes } : null })
  })
  return Object.keys(fields).some(k => k.startsWith('photos')) ? null : { items, driver }
}

// Per-platform check for photo posts, same shape as the video check so accounts that can't take it are skipped
// with a reason.
function photoChecks(items: PhotoItem[], driver: string, publicMedia: boolean): Record<string, { ok: boolean, reasons: { code: string }[] }> {
  const unsupported = { ok: false, reasons: [{ code: 'photo_unsupported' }] }
  // Instagram downloads photos from a URL. Server disk only works if Posmed itself is publicly reachable.
  const igProblems = driver === 'local' && !publicMedia
    ? [{ code: 'photo_needs_public_url' }]
    : items.some(i => !i.ig)
      ? [{ code: 'instagram_skipped' }]
      : items.some(i => !igRatioOk(i.ig!.width, i.ig!.height)) ? [{ code: 'photo_ratio' }] : items.some(i => i.ig!.bytes > PHOTO_MAX_BYTES) ? [{ code: 'photo_too_large' }] : []
  return {
    instagram: { ok: !igProblems.length, reasons: igProblems },
    facebook: { ok: true, reasons: [] },
    youtube: unsupported,
    tiktok: unsupported,
    threads: unsupported,
  }
}

async function findByKey(db: Db, workspaceId: string, key: string): Promise<CreateContentResult | null> {
  const [row] = await db.select({ id: contents.id }).from(contents).where(and(eq(contents.workspaceId, workspaceId), eq(contents.idempotencyKey, key))).limit(1)
  if (!row) return null
  const list = await db.select({ id: targets.id }).from(targets).where(eq(targets.contentId, row.id))
  return { ok: true, duplicate: true, contentId: row.id, targetIds: list.map(t => t.id), skipped: [] }
}

// Platform text overrides, TikTok settings and YouTube visibility are stored together in platform_json.
export function platformJsonOf(platformText: Partial<Record<Platform, PlatformText>>, tiktok: Omit<TiktokSettings, 'caption'>, youtube: { privacy?: YoutubePrivacy } = {}): string | null {
  const out: Record<string, object> = { ...platformText }
  if (Object.keys(tiktok).length) out.tiktok = { ...platformText.tiktok, ...tiktok }
  if (youtube.privacy) out.youtube = { ...platformText.youtube, privacy: youtube.privacy }
  return Object.keys(out).length ? JSON.stringify(out) : null
}

// Statuses that lock the content from editing: the platform has received or is receiving the text.
export const EDIT_LOCKED = ['publishing', 'published', 'awaiting_manual'] as const

export type UpdateContentResult
  = | { ok: true }
    | { ok: false, status: number, code: string, fields?: Record<string, string> }

// Edits title, caption, hashtags, per-platform text and TikTok settings as long as no target has started
// sending. Video and cover can't be replaced. If tiktok isn't sent, the old TikTok settings are kept.
export async function updateContent(db: Db, workspaceId: string, contentId: string, input: Pick<ContentInput, 'title' | 'text' | 'hashtags' | 'platformText' | 'tiktok' | 'youtube' | 'tiktokDirect' | 'createdBy'> & { targets?: Record<string, { title?: string | null, caption?: string | null } | null> }, now = Date.now()): Promise<UpdateContentResult> {
  const [content] = await db.select().from(contents).where(and(eq(contents.id, contentId), eq(contents.workspaceId, workspaceId))).limit(1)
  if (!content) return { ok: false, status: 404, code: 'not_found' }
  const list = await db.select().from(targets).where(eq(targets.contentId, contentId))
  if (list.some(t => (EDIT_LOCKED as readonly string[]).includes(t.status))) return { ok: false, status: 409, code: 'content_locked' }

  const fields: Record<string, string> = {}
  const keepTiktok = input.tiktok === undefined
  const texts = validateTexts(input, fields)
  if (keepTiktok) {
    const old = content.platformJson ? (JSON.parse(content.platformJson) as { tiktok?: TiktokSettings }).tiktok : undefined
    const { caption: _, ...rest } = old ?? {}
    texts.tiktok = rest
  }
  // Same for YouTube visibility: an edit that doesn't send it keeps the stored one.
  if (input.youtube === undefined) {
    const old = content.platformJson ? (JSON.parse(content.platformJson) as { youtube?: { privacy?: YoutubePrivacy } }).youtube?.privacy : undefined
    texts.youtube = old ? { privacy: old } : {}
  }
  const live = list.filter(t => t.status !== 'cancelled')
  // Per-account text. Targets not mentioned keep their text.
  const ownText = new Map(live.map(t => [t.id, input.targets && t.id in input.targets
    ? validateTargetText(input.targets[t.id], t.platform as Platform, `targets.${t.id}`, fields)
    : storedText(t.textJson)]))
  // Accounts still in draft may have no text, it gets checked when scheduling.
  requireTexts(texts, live.filter(t => t.status !== 'draft').map(t => ({ platform: t.platform as Platform, own: ownText.get(t.id) })), fields)
  if (input.tiktokDirect && !texts.tiktok.privacy && live.some(t => t.platform === 'tiktok' && t.status === 'scheduled')) fields['tiktok.privacy'] ??= 'required'
  if (Object.keys(fields).length) return { ok: false, status: 422, code: 'invalid_input', fields }

  const changed: string[] = (['title', 'text', 'hashtags'] as const).filter(k => (content[k] ?? null) !== texts[k])
  const platformJson = platformJsonOf(texts.platformText, texts.tiktok, texts.youtube)
  if ((content.platformJson ?? null) !== platformJson) changed.push('platformText')
  const targetUpdates = live.filter(t => (t.textJson ?? null) !== targetTextJson(ownText.get(t.id)))
  if (targetUpdates.length) changed.push('targetText')
  if (!changed.length) return { ok: true }
  await batch(db, [
    db.update(contents).set({ title: texts.title, text: texts.text, hashtags: texts.hashtags, platformJson }).where(eq(contents.id, contentId)),
    ...targetUpdates.map(t => db.update(targets).set({ textJson: targetTextJson(ownText.get(t.id)), updatedAt: now }).where(eq(targets.id, t.id))),
    ...(live.length ? [db.insert(targetEvents).values(live.map(t => ({ id: ulid(now), workspaceId, targetId: t.id, event: 'edited' as const, source: 'manual' as const, toJson: JSON.stringify({ fields: changed }), actorUserId: input.createdBy, createdAt: now })))] : []),
  ])
  return { ok: true }
}

// Text still missing for one target before scheduling, from stored data. null means complete.
export function missingText(content: { title: string | null, text: string | null, hashtags: string | null, platformJson: string | null }, target: { platform: string, textJson: string | null, format?: string }): 'title' | 'text' | null {
  if (target.format === 'story') return null
  const all = content.platformJson ? JSON.parse(content.platformJson) as Partial<Record<Platform, PlatformText>> : {}
  const texts = { title: content.title, text: composeCaption(content.text, content.hashtags) || null, hashtags: null, platformText: all, tiktok: {}, youtube: {} }
  const fields: Record<string, string> = {}
  requireTexts(texts, [{ platform: target.platform as Platform, own: storedText(target.textJson) }], fields)
  return fields.title ? 'title' : fields.text ? 'text' : null
}
