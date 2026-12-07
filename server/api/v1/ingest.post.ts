// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brands, channels, brandChannels } from '../../db/schema'
import { createContent, parsePhotoInput, type ContentInput, type PlatformText } from '../../publishing/contents'
import { loadContents } from '../../publishing/views'
import { findClashes, type Clash } from '../../publishing/clashes'
import { batch } from '../../db/helpers'
import { contentLabel, insertLog, insertNotification } from '../../notifications/record'
import type { Platform } from '../../media/mp4'

// Creates content and its schedule from another system (cron, CI, script, CLI). Upload the video first via
// /api/v1/uploads, then reference it with upload_id. Repeating a request with the same idempotency_key returns
// the existing content without creating a duplicate.
//
// {
//   "brand": "ohkokbisa", "upload_id": "01J…", "idempotency_key": "ohkokbisa-2026-11-10",
//   "publish_date": "2026-11-10", "status": "scheduled",
//   "title": "…", "text": "…", "hashtags": "#a #b",
//   "youtube": { "title": "…", "description": "…" }, "instagram": { "caption": "…" },
//   "tiktok": { "caption": "…", "privacy": "PUBLIC_TO_EVERYONE", "allow_comment": true },
//   "schedule": { "youtube": "07:00" }, "platforms": ["youtube", "instagram"],
//   "accounts": { "@jitilabs": { "title": "…", "caption": "…", "time": "08:00" }, "@ohkokbisa": { "format": "story" } },
//   "dry_run": false
// }
//
// Photo posts: replace upload_id with photos, [{ "upload_id": "…", "instagram_upload_id": "…" }], photos from
// /api/v1/uploads/photo (JPEG). instagram_upload_id is optional, a version of the photo already cropped to a ratio
// between 4:5 and 1.91:1 for Instagram. Without it the original is used, and Instagram is skipped if the ratio is
// out of range. One photo goes out as a feed post, 2 to 10 photos as a carousel. YouTube and TikTok are skipped.
//
// dry_run true runs all the same validation and returns the targets that would be created, without saving
// content, targets, logs, or notifications. An idempotency key that's already used is still reported as duplicate.
//
// clashes holds a warning when the same account already has a post within 30 minutes. Warning only.
//
// accounts overrides text and time per account, keyed by username (with or without @) or account id. Account text
// wins over per-platform text, which wins over the main text.
//
// title is required when there's a YouTube target. text is required unless every target platform has its own
// caption (youtube.description, instagram.caption, and so on).
const PLATFORMS: Platform[] = ['youtube', 'instagram', 'tiktok', 'facebook', 'threads']

export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  if (!body || typeof body !== 'object') throw apiError(400, 'invalid_json')
  const db = getDb(event)

  const fields: Record<string, string> = {}
  const slug = typeof body.brand === 'string' ? body.brand.trim().toLowerCase() : ''
  if (!slug) fields.brand = 'required'
  if (typeof body.idempotency_key !== 'string' || !body.idempotency_key.trim()) fields.idempotency_key = 'required'
  // Video posts use upload_id, photo posts use photos (1 to 10 photos).
  const photos = parsePhotoInput(body.photos)
  if (!photos && (typeof body.upload_id !== 'string' || !body.upload_id)) fields.upload_id = 'required'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  const [brand] = await db.select().from(brands).where(and(eq(brands.workspaceId, key.workspaceId), eq(brands.slug, slug))).limit(1)
  if (!brand) throw apiError(404, 'brand_not_found')
  if (key.brandId && key.brandId !== brand.id) throw apiError(403, 'brand_not_allowed')

  // Per-platform times and the platform list are translated into per-account choices in the brand.
  const schedule = (body.schedule ?? {}) as Record<string, unknown>
  const only = Array.isArray(body.platforms) ? body.platforms.map(String) : null
  const linked = await db.select({ id: channels.id, platform: channels.platform, handle: channels.handle }).from(brandChannels)
    .innerJoin(channels, eq(channels.id, brandChannels.channelId)).where(eq(brandChannels.brandId, brand.id))
  const choice: ContentInput['channels'] = {}
  for (const c of linked) {
    const time = schedule[c.platform]
    choice[c.id] = { enabled: !only || only.includes(c.platform), ...(typeof time === 'string' ? { time } : {}) }
  }
  const accounts = body.accounts && typeof body.accounts === 'object' ? body.accounts as Record<string, Record<string, unknown> | null> : {}
  const norm = (h: string) => h.trim().replace(/^@/, '').toLowerCase()
  for (const [ref, v] of Object.entries(accounts)) {
    const c = linked.find(l => l.id === ref || (l.handle && norm(l.handle) === norm(ref)))
    if (!c) throw apiError(422, 'invalid_input', { fields: { [`accounts.${ref}`]: 'account_not_in_brand' } })
    if (!v || typeof v !== 'object') continue
    choice[c.id] = {
      ...choice[c.id],
      ...(typeof v.enabled === 'boolean' ? { enabled: v.enabled } : {}),
      ...(typeof v.time === 'string' ? { time: v.time } : {}),
      ...(v.format === 'story' ? { format: 'story' } : {}),
      title: typeof v.title === 'string' ? v.title : null,
      caption: typeof (v.caption ?? v.description) === 'string' ? (v.caption ?? v.description) as string : null,
    }
  }
  const platformText: Partial<Record<Platform, PlatformText>> = {}
  for (const p of PLATFORMS) {
    const v = body[p] as Record<string, unknown> | undefined
    if (!v || typeof v !== 'object') continue
    platformText[p] = {
      title: typeof v.title === 'string' ? v.title : undefined,
      caption: typeof v.caption === 'string' ? v.caption : typeof v.description === 'string' ? v.description : undefined,
    }
  }

  // TikTok settings use snake_case names like the other fields in the public API.
  const tk = body.tiktok as Record<string, unknown> | undefined
  const tiktok: ContentInput['tiktok'] = tk && typeof tk === 'object'
    ? {
        privacy: tk.privacy as never,
        allowComment: tk.allow_comment === true,
        allowDuet: tk.allow_duet === true,
        allowStitch: tk.allow_stitch === true,
        brandOrganic: tk.brand_organic === true,
        brandContent: tk.brand_content === true,
        aigc: tk.aigc === true,
      }
    : null

  const res = await createContent(db, key.workspaceId, {
    tiktok,
    tiktokDirect: await tiktokDirect(event, key.workspaceId),
    brandId: brand.id,
    uploadId: photos ? null : String(body.upload_id),
    photos,
    coverUploadId: typeof body.cover_upload_id === 'string' && body.cover_upload_id ? body.cover_upload_id : null,
    title: body.title as string | null,
    text: body.text as string | null,
    hashtags: body.hashtags as string | null,
    platformText,
    publishDate: body.publish_date as string | null,
    channels: choice,
    status: body.status === 'draft' ? 'draft' : 'scheduled',
    source: 'api',
    publicMedia: !!reachableOrigin(event),
    idempotencyKey: String(body.idempotency_key),
    createdBy: key.userId,
    dryRun: body.dry_run === true,
  }, Date.now(), await scheduleHorizonDays(event, key.workspaceId))
  const now = Date.now()
  const keyInfo = { key: key.keyName, prefix: key.keyPrefix, brand: brand.name, idempotencyKey: String(body.idempotency_key).slice(0, 200) }
  if (!res.ok) {
    // A dry run that fails validation isn't logged to "Riwayat sistem", since trying things out is what it's for.
    if (body.dry_run !== true) await insertLog(db, { workspaceId: key.workspaceId, source: 'api', level: 'warn', code: 'ingest_rejected', data: { ...keyInfo, errorCode: res.code, fields: res.fields ?? null }, refType: 'api_key', refId: key.keyId, now })
    // Field names follow the public API.
    const map: Record<string, string> = { uploadId: 'upload_id', coverUploadId: 'cover_upload_id', publishDate: 'publish_date', idempotencyKey: 'idempotency_key' }
    const out = res.fields ? Object.fromEntries(Object.entries(res.fields).map(([k, v]) => [map[k] ?? k, v])) : undefined
    throw apiError(res.status, res.code, out ? { fields: out } : {})
  }
  const handles = new Map(linked.map(c => [c.id, c.handle]))
  const clashOut = (list: Clash[]) => list.map(c => ({
    channel: handles.get(c.channelId) ?? c.channelId,
    scheduled_at: new Date(c.at).toISOString(),
    near: v1ClashNear(key, c.others),
    suggestion: new Date(c.suggestion).toISOString(),
  }))
  if (res.planned && !res.duplicate) {
    const planned = res.planned
    return {
      dry_run: true,
      duplicate: false,
      targets: planned.map(t => ({ platform: t.platform, channel: handles.get(t.channelId) ?? null, scheduled_at: new Date(t.scheduledAt).toISOString(), status: t.status })),
      skipped: res.skipped.map(s => ({ platform: s.platform, reasons: s.reasons.map(r => r.code) })),
      clashes: clashOut(await findClashes(db, key.workspaceId, planned.map(t => ({ channelId: t.channelId, at: t.scheduledAt })))),
    }
  }
  const [content] = await loadContents(db, key.workspaceId, { ids: [res.contentId] })
  // Idempotency keys are unique per workspace. A key reused for another brand must not hand back that brand's post.
  if (res.duplicate && content!.brand?.id !== brand.id) throw apiError(409, 'idempotency_key_conflict')
  const title = contentLabel({ title: content!.title, text: content!.text, caption: null })
  const logged = insertLog(db, { workspaceId: key.workspaceId, source: 'api', level: 'info', code: res.duplicate ? 'ingest_duplicate' : 'ingest_created', data: { ...keyInfo, title, targets: res.targetIds.length, skipped: res.skipped.length }, refType: 'content', refId: res.contentId, now })
  // A dry run with an already used idempotency key only reports the existing content.
  if (body.dry_run === true) {
    return {
      dry_run: true,
      content_id: res.contentId,
      duplicate: true,
      targets: content!.targets.map(t => ({ id: t.id, platform: t.platform, channel: t.channel?.handle ?? t.channel?.displayName ?? null, scheduled_at: new Date(t.scheduledAt).toISOString(), status: t.status })),
      skipped: [],
      clashes: [],
    }
  }
  // New videos coming in through the API also show up in "Notifikasi", a repeated ingest doesn't.
  await batch(db, res.duplicate
    ? [logged]
    : [logged, insertNotification(db, { workspaceId: key.workspaceId, event: 'ingested', brandId: brand.id, contentId: res.contentId, data: { title, brand: brand.name, targets: res.targetIds.length }, now })])
  setResponseStatus(event, res.duplicate ? 200 : 201)
  return {
    content_id: res.contentId,
    duplicate: res.duplicate,
    targets: content!.targets.map(t => ({ id: t.id, platform: t.platform, channel: t.channel?.handle ?? t.channel?.displayName ?? null, scheduled_at: new Date(t.scheduledAt).toISOString(), status: t.status })),
    skipped: res.skipped.map(s => ({ platform: s.platform, reasons: s.reasons.map(r => r.code) })),
    // Clash warning for new content. A repeated ingest isn't checked again.
    clashes: res.duplicate ? [] : clashOut(await findClashes(db, key.workspaceId, content!.targets.filter(t => t.channel).map(t => ({ channelId: t.channel!.id, at: t.scheduledAt })), { excludeContentId: res.contentId })),
  }
})
