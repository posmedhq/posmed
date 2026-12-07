// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, desc, eq, exists, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm'
import { brands, channels, contents, targetEvents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { MANUAL_EXPIRE_MS } from './manual'
import type { TargetRow } from './types'
import { parseTargetText, type TargetText } from './target-text'
import { imageUrl } from '../utils/images'
import { parsePhotos } from '../../shared/photos'
import { parseStats } from './stats'

// Content and target shape for the dashboard. No file paths or tokens.

export interface TargetView {
  id: string
  contentId: string
  platform: string
  // short, reels, feed, carousel, or story.
  format: string
  channel: { id: string, displayName: string, handle: string | null, avatarUrl: string | null } | null
  scheduledAt: number
  status: string
  attempts: number
  lastErrorCode: string | null
  lastError: string | null
  platformPostUrl: string | null
  publishedAt: number | null
  warningCode: string | null
  warning: string | null
  // Text just for this account (YouTube title, caption). Empty means it follows the platform text or main text.
  text: TargetText
  // TikTok inbox: deadline to mark it posted before it expires.
  expiresAt: number | null
  // Views, likes, comments from the platform, with when they were read. YouTube only for now.
  stats: { views: number, likes: number, comments: number } | null
  statsAt: number | null
}

export interface ContentView {
  id: string
  title: string | null
  text: string | null
  hashtags: string | null
  platformText: Record<string, { title?: string, caption?: string }>
  // pausedAt is set while the brand is paused, its scheduled targets are held until it resumes.
  brand: { id: string, name: string, logoUrl: string | null, timezone: string, pausedAt: number | null } | null
  durationSec: number | null
  videoBytes: number | null
  source: string
  // video, photo, or carousel. photoCount is the number of photos for a photo post.
  kind: string
  photoCount: number
  // Image for lists: the permanent thumbnail, or the cover while it still exists. Null if neither exists.
  thumbUrl: string | null
  // The video file is still in storage. After retention, mediaDeletedAt is set and the video can't be played.
  hasVideo: boolean
  mediaDeletedAt: number | null
  createdAt: number
  targets: TargetView[]
}

const targetFields = {
  id: targets.id,
  contentId: targets.contentId,
  platform: targets.platform,
  format: targets.format,
  scheduledAt: targets.scheduledAt,
  status: targets.status,
  attempts: targets.attempts,
  lastErrorCode: targets.lastErrorCode,
  lastError: targets.lastError,
  platformPostUrl: targets.platformPostUrl,
  publishedAt: targets.publishedAt,
  warningCode: targets.warningCode,
  warning: targets.warning,
  textJson: targets.textJson,
  statsJson: targets.statsJson,
  statsAt: targets.statsAt,
  updatedAt: targets.updatedAt,
  channelId: channels.id,
  channelName: channels.displayName,
  channelHandle: channels.handle,
  channelAvatar: channels.avatarUrl,
}

type TargetJoin = { [K in keyof typeof targetFields]: unknown } & { channelId: string | null }

function toTargetView(r: TargetJoin): TargetView {
  return {
    id: r.id as string,
    contentId: r.contentId as string,
    platform: r.platform as string,
    format: r.format as string,
    channel: r.channelId ? { id: r.channelId, displayName: r.channelName as string, handle: r.channelHandle as string | null, avatarUrl: r.channelAvatar as string | null } : null,
    scheduledAt: r.scheduledAt as number,
    status: r.status as string,
    attempts: r.attempts as number,
    lastErrorCode: r.lastErrorCode as string | null,
    lastError: r.lastError as string | null,
    platformPostUrl: r.platformPostUrl as string | null,
    publishedAt: r.publishedAt as number | null,
    warningCode: r.warningCode as string | null,
    warning: r.warning as string | null,
    expiresAt: r.status === 'awaiting_manual' ? (r.updatedAt as number) + MANUAL_EXPIRE_MS : null,
    text: parseTargetText(r.textJson as string | null),
    stats: parseStats(r.statsJson as string | null),
    statsAt: r.statsAt as number | null,
  }
}

// The file name goes in the query so the browser cache busts when the thumbnail changes, e.g. the cover becoming
// the thumbnail.
function thumbUrlOf(c: { id: string, thumbPath: string | null, coverPath: string | null }) {
  const key = c.thumbPath ?? c.coverPath
  return key ? `/api/contents/${c.id}/thumb?v=${encodeURIComponent(key.split('/').pop()!)}` : null
}

// Status groups for the Video page filter. A video matches when any of its targets is in the group.
export const CONTENT_STATUS_FILTERS = {
  draft: ['draft'],
  scheduled: ['scheduled', 'publishing', 'awaiting_manual', 'blocked_unverified'],
  published: ['published'],
  failed: ['failed', 'expired'],
  cancelled: ['cancelled'],
} as const
export type ContentStatusFilter = keyof typeof CONTENT_STATUS_FILTERS

export async function loadContents(db: Db, workspaceId: string, opts: { ids?: string[], brandId?: string, status?: ContentStatusFilter, search?: string, limit?: number } = {}): Promise<ContentView[]> {
  const where = [eq(contents.workspaceId, workspaceId)]
  if (opts.ids) where.push(inArray(contents.id, opts.ids.length ? opts.ids : ['']))
  if (opts.brandId) where.push(eq(contents.brandId, opts.brandId))
  if (opts.status) {
    where.push(exists(db.select({ one: sql`1` }).from(targets)
      .where(and(eq(targets.contentId, contents.id), inArray(targets.status, [...CONTENT_STATUS_FILTERS[opts.status]])))))
  }
  if (opts.search) {
    // Case-insensitive match on the title or the caption. % and _ typed by the user are matched literally.
    const pattern = `%${opts.search.toLowerCase().replace(/[\\%_]/g, m => `\\${m}`)}%`
    where.push(or(
      sql`lower(${contents.title}) like ${pattern} escape '\\'`,
      sql`lower(${contents.text}) like ${pattern} escape '\\'`,
    )!)
  }
  const rows = await db.select({ content: contents, brand: brands }).from(contents)
    .leftJoin(brands, eq(brands.id, contents.brandId))
    .where(and(...where)).orderBy(desc(contents.createdAt)).limit(opts.limit ?? 50)
  if (!rows.length) return []
  const list = await db.select(targetFields).from(targets).leftJoin(channels, eq(channels.id, targets.channelId))
    .where(inArray(targets.contentId, rows.map(r => r.content.id))).orderBy(asc(targets.scheduledAt))
  return rows.map(({ content: c, brand: b }) => ({
    id: c.id,
    title: c.title,
    text: c.text,
    hashtags: c.hashtags,
    platformText: c.platformJson ? JSON.parse(c.platformJson) : {},
    brand: b ? { id: b.id, name: b.name, logoUrl: imageUrl(b.logoPath), timezone: b.timezone, pausedAt: b.pausedAt } : null,
    durationSec: c.durationSec,
    videoBytes: c.videoBytes,
    source: c.source,
    kind: c.kind,
    photoCount: parsePhotos(c.mediaJson).length,
    thumbUrl: thumbUrlOf(c),
    hasVideo: !!c.videoPath && !c.mediaDeletedAt,
    mediaDeletedAt: c.mediaDeletedAt,
    createdAt: c.createdAt,
    targets: list.filter(t => t.contentId === c.id).map(t => toTargetView(t as TargetJoin)),
  }))
}

// Targets with their content title and brand, for the calendar and Beranda.
async function loadScheduleRows(db: Db, where: SQL[], limit = 500) {
  const rows = await db.select({ ...targetFields, title: contents.title, text: contents.text, brandId: brands.id, brandName: brands.name, brandLogo: brands.logoPath, timezone: brands.timezone, brandPausedAt: brands.pausedAt })
    .from(targets)
    .innerJoin(contents, eq(contents.id, targets.contentId))
    .leftJoin(channels, eq(channels.id, targets.channelId))
    .leftJoin(brands, eq(brands.id, contents.brandId))
    .where(and(...where)).orderBy(asc(targets.scheduledAt)).limit(limit)
  return rows.map(r => ({
    ...toTargetView(r as TargetJoin),
    title: r.title ?? r.text?.slice(0, 80) ?? null,
    brand: r.brandId ? { id: r.brandId, name: r.brandName!, logoUrl: imageUrl(r.brandLogo), timezone: r.timezone!, pausedAt: r.brandPausedAt ?? null } : null,
  }))
}

// Targets within a time range, for the calendar.
export function loadSchedule(db: Db, workspaceId: string, from: number, to: number, brandId?: string) {
  const where = [eq(targets.workspaceId, workspaceId), gte(targets.scheduledAt, from), lt(targets.scheduledAt, to)]
  if (brandId) where.push(eq(contents.brandId, brandId))
  return loadScheduleRows(db, where)
}

// Targets with given statuses and no time bound, for example ones needing user action.
export function loadTargetsByStatus(db: Db, workspaceId: string, statuses: TargetRow['status'][], limit = 20) {
  return loadScheduleRows(db, [eq(targets.workspaceId, workspaceId), inArray(targets.status, statuses)], limit)
}

export async function loadTargetEvents(db: Db, workspaceId: string, contentId: string) {
  return db.select({ id: targetEvents.id, targetId: targetEvents.targetId, event: targetEvents.event, source: targetEvents.source, fromJson: targetEvents.fromJson, toJson: targetEvents.toJson, createdAt: targetEvents.createdAt })
    .from(targetEvents).innerJoin(targets, eq(targets.id, targetEvents.targetId))
    .where(and(eq(targetEvents.workspaceId, workspaceId), eq(targets.contentId, contentId)))
    .orderBy(asc(targetEvents.createdAt)).limit(200)
}
