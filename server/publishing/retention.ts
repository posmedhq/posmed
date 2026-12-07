// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { parsePhotos } from '../../shared/photos'
import { contents, planLimits, storageConfigs, targets, uploads, users, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { logFile } from '../notifications/record'

// File retention. Videos are removed from storage N days after all their
// targets finish. Content and target rows stay, so history, links to the platform posts and thumbnails remain.
//
// Retention length: the workspace's Penyimpanan setting when it uses its own storage (always the case on CE),
// otherwise the plan limit in plan_limits (pool storage on cloud). NULL means never delete.
//
// A target counts as finished when it's published, cancelled, failed or expired. While any is still draft,
// scheduled, sending or waiting for a manual post, the video is left alone.

const DAY = 86_400_000
const PENDING = ['draft', 'scheduled', 'publishing', 'awaiting_manual', 'blocked_unverified'] as const
// 0 means right after every target has finished (picked up by the next hourly run).
export const RETENTION_CHOICES = [0, 3, 7, 14, 30, 90] as const

export async function retentionDaysFor(db: Db, workspaceId: string): Promise<number | null> {
  const [own] = await db.select({ days: storageConfigs.retentionDays }).from(storageConfigs).where(eq(storageConfigs.workspaceId, workspaceId)).limit(1)
  if (own) return own.days ?? null
  const [plan] = await db.select({ days: planLimits.retentionDays }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  return plan?.days ?? null
}

export interface ExpiredMedia {
  id: string
  workspaceId: string
  storageRef: string | null
  title: string | null
  videoPath: string | null
  // Photos of a photo post or carousel, from media_json.
  photoKeys: string[]
  coverPath: string | null
  thumbPath: string | null
  doneAt: number
  days: number
}

// Content whose video is past retention, oldest finished first.
export async function expiredMedia(db: Db, now: number, limit = 20): Promise<ExpiredMedia[]> {
  // When content finished: the publish time or last status change across all its targets, whichever is latest.
  const doneAt = sql<number>`max(max(coalesce(${targets.publishedAt}, ${targets.updatedAt}), ${targets.scheduledAt}))`
  const pending = sql<number>`sum(case when ${inArray(targets.status, [...PENDING])} then 1 else 0 end)`
  const rows = await db.select({
    id: contents.id,
    workspaceId: contents.workspaceId,
    storageRef: contents.storageRef,
    title: contents.title,
    videoPath: contents.videoPath,
    mediaJson: contents.mediaJson,
    coverPath: contents.coverPath,
    thumbPath: contents.thumbPath,
    doneAt,
  }).from(contents)
    .innerJoin(targets, eq(targets.contentId, contents.id))
    .where(and(or(isNotNull(contents.videoPath), isNotNull(contents.mediaJson)), isNull(contents.mediaDeletedAt)))
    .groupBy(contents.id)
    .having(sql`${pending} = 0`)
    .orderBy(doneAt)
    .limit(500)

  const daysByWorkspace = new Map<string, number | null>()
  const out: ExpiredMedia[] = []
  for (const r of rows) {
    if (!daysByWorkspace.has(r.workspaceId)) daysByWorkspace.set(r.workspaceId, await retentionDaysFor(db, r.workspaceId))
    const days = daysByWorkspace.get(r.workspaceId)
    if (days == null || Number(r.doneAt) + days * DAY > now) continue
    const { mediaJson, ...rest } = r
    const photoKeys = [...new Set(parsePhotos(mediaJson).flatMap(p => [p.key, ...(p.ig ? [p.ig.key] : [])]))]
    out.push({ ...rest, photoKeys, doneAt: Number(r.doneAt), days })
    if (out.length >= limit) break
  }
  return out
}

// Deletes one content's files via `remove` (the storage driver, supplied by the caller), then marks the content.
// If there's no thumbnail yet, the cover is kept and used as the thumbnail so the list still has an image.
export type RemoveFile = (workspaceId: string, storageRef: string | null, key: string) => Promise<void>

// reason is why, for the file log: retention after the plan's days, the "free up space" button, or one post by hand.
export async function purgeMedia(db: Db, item: ExpiredMedia, remove: RemoveFile, now = Date.now(), reason: 'retention' | 'purge' | 'manual' = 'retention') {
  const keepCover = !item.thumbPath && !!item.coverPath
  if (item.videoPath) await remove(item.workspaceId, item.storageRef, item.videoPath)
  // Thumbnails never come straight from a photo (they're made separately), so all photos can be deleted.
  for (const key of item.photoKeys) {
    if (key !== item.thumbPath) await remove(item.workspaceId, item.storageRef, key)
  }
  if (item.coverPath && !keepCover) await remove(item.workspaceId, item.storageRef, item.coverPath)
  await db.update(contents).set({
    videoPath: null,
    coverPath: null,
    thumbPath: keepCover ? item.coverPath : item.thumbPath,
    mediaDeletedAt: now,
  }).where(eq(contents.id, item.id))
  // Sizes come from the upload rows of the deleted keys, the content itself doesn't store them all.
  const keys = [item.videoPath, ...item.photoKeys, keepCover ? null : item.coverPath].filter((k): k is string => !!k)
  const sized = keys.length ? await db.select({ bytes: uploads.sizeBytes }).from(uploads).where(and(eq(uploads.workspaceId, item.workspaceId), inArray(uploads.key, keys))) : []
  await logFile(db, { workspaceId: item.workspaceId, uploaded: false, source: reason === 'retention' ? 'worker' : 'api', filename: item.title ?? null, size: sized.reduce((n, r) => n + r.bytes, 0), reason, contentId: item.id, now })
}

export async function runRetention(db: Db, remove: RemoveFile, now = Date.now(), limit = 20) {
  const items = await expiredMedia(db, now, limit)
  let deleted = 0
  for (const item of items) {
    try {
      await purgeMedia(db, item, remove, now)
      deleted++
    }
    catch (err) {
      // Files that failed to delete are retried on the next run.
      console.error('[posmed] retensi gagal', item.id, err instanceof Error ? err.message : err)
    }
  }
  return deleted
}

// Files a user may delete by hand. Content with nothing still pending, and files not yet deleted.
// With onlyPublished, content that has a failed target is skipped too, so a later "Coba lagi" still has its file.
export async function deletableMedia(db: Db, workspaceId: string, opts: { contentId?: string, onlyPublished?: boolean } = {}): Promise<ExpiredMedia[]> {
  const doneAt = sql<number>`max(max(coalesce(${targets.publishedAt}, ${targets.updatedAt}), ${targets.scheduledAt}))`
  const pending = sql<number>`sum(case when ${inArray(targets.status, [...PENDING])} then 1 else 0 end)`
  const failed = sql<number>`sum(case when ${targets.status} = 'failed' then 1 else 0 end)`
  const rows = await db.select({
    id: contents.id,
    workspaceId: contents.workspaceId,
    storageRef: contents.storageRef,
    title: contents.title,
    videoPath: contents.videoPath,
    mediaJson: contents.mediaJson,
    coverPath: contents.coverPath,
    thumbPath: contents.thumbPath,
    doneAt,
  }).from(contents)
    .innerJoin(targets, eq(targets.contentId, contents.id))
    .where(and(
      eq(contents.workspaceId, workspaceId),
      ...(opts.contentId ? [eq(contents.id, opts.contentId)] : []),
      or(isNotNull(contents.videoPath), isNotNull(contents.mediaJson)),
      isNull(contents.mediaDeletedAt),
    ))
    .groupBy(contents.id)
    .having(opts.onlyPublished ? sql`${pending} = 0 and ${failed} = 0` : sql`${pending} = 0`)
    .orderBy(doneAt)
    .limit(500)
  return rows.map(({ mediaJson, ...rest }) => ({
    ...rest,
    photoKeys: [...new Set(parsePhotos(mediaJson).flatMap(p => [p.key, ...(p.ig ? [p.ig.key] : [])]))],
    doneAt: Number(rest.doneAt),
    days: 0,
  }))
}

export interface MediaUsage {
  // Files still needed: something is waiting to post, or a failed post may be retried.
  waiting: { count: number, bytes: number }
  // Files of posts that are fully done, removable by hand or by retention.
  done: { count: number, bytes: number }
}

// How much of the storage holds files still needed and how much holds files of finished posts. Sizes come from
// the recorded upload sizes (video and photos), so they're close to but not exactly the bucket size.
export async function mediaUsage(db: Db, workspaceId: string): Promise<MediaUsage> {
  const rows = await db.select({
    videoBytes: contents.videoBytes,
    mediaJson: contents.mediaJson,
    blocking: sql<number>`sum(case when ${inArray(targets.status, [...PENDING, 'failed'])} then 1 else 0 end)`,
  }).from(contents)
    .innerJoin(targets, eq(targets.contentId, contents.id))
    .where(and(eq(contents.workspaceId, workspaceId), or(isNotNull(contents.videoPath), isNotNull(contents.mediaJson)), isNull(contents.mediaDeletedAt)))
    .groupBy(contents.id)
  const usage: MediaUsage = { waiting: { count: 0, bytes: 0 }, done: { count: 0, bytes: 0 } }
  for (const r of rows) {
    const photos = parsePhotos(r.mediaJson).reduce((sum, p) => sum + (p.bytes ?? 0) + (p.ig?.bytes ?? 0), 0)
    const bucket = Number(r.blocking) > 0 ? usage.waiting : usage.done
    bucket.count++
    bucket.bytes += (r.videoBytes ?? 0) + photos
  }
  return usage
}
