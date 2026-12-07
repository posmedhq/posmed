// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, inArray } from 'drizzle-orm'
import { brands, channels, contents, jobs, notifications, targetEvents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { ulid } from '../utils/ids'
import { contentLabel, insertLog, insertNotification, type NotificationData } from '../notifications/record'
import { requireNextStatus } from './status'
import { tiktokCaption } from './tiktok'
import { contentForTarget } from './target-text'
import type { TargetRow } from './types'

// Targets waiting on manual action (TikTok inbox: the account owner taps Post on their phone). The first
// notification goes out when the video hits the inbox, repeats at 6 and 20 hours if not marked, and after
// 24 hours the target becomes expired. The user can resend ("Kirim ulang") from expired.
const HOUR = 60 * 60_000
export const MANUAL_REMINDERS_MS = [6 * HOUR, 20 * HOUR]
export const MANUAL_EXPIRE_MS = 24 * HOUR
// TikTok status is polled every 15 minutes, well under the 30 requests per minute per account limit.
export const MANUAL_CHECK_EVERY_MS = 15 * 60_000

// Asks the platform whether the video has been posted. null means not confirmed yet.
export type ManualChecker = (target: TargetRow, publishId: string, username: string | null) => Promise<{ postId: string, postUrl: string | null } | null>

export interface ManualResult {
  reminded: number
  expired: number
  confirmed: number
}

export async function sweepManual(db: Db, opts: { now?: number, check?: ManualChecker } = {}): Promise<ManualResult> {
  const now = opts.now ?? Date.now()
  const result: ManualResult = { reminded: 0, expired: 0, confirmed: 0 }
  const waiting = await db.select().from(targets).where(eq(targets.status, 'awaiting_manual'))
  if (!waiting.length) return result
  const ids = waiting.map(t => t.id)
  // Last reminder already sent per target (0 means only the first notification so far). Read from its number,
  // not the notification count, because after a long tick outage reminder 1 can get skipped.
  const sent = await db.select({ targetId: notifications.targetId, dataJson: notifications.dataJson }).from(notifications)
    .where(and(inArray(notifications.targetId, ids), eq(notifications.event, 'awaiting_manual')))
  const lastReminder = new Map<string, number>()
  for (const n of sent) {
    const r = Number((n.dataJson ? JSON.parse(n.dataJson) as { reminder?: number } : {}).reminder ?? 0)
    lastReminder.set(n.targetId!, Math.max(lastReminder.get(n.targetId!) ?? 0, r))
  }

  for (const target of waiting) {
    // updated_at is set when the target enters awaiting_manual and stays untouched until the status changes.
    const age = now - target.updatedAt
    const [content] = await db.select().from(contents).where(eq(contents.id, target.contentId)).limit(1)
    const [channel] = target.channelId ? await db.select().from(channels).where(eq(channels.id, target.channelId)).limit(1) : []
    const [brand] = content?.brandId ? await db.select({ name: brands.name }).from(brands).where(eq(brands.id, content.brandId)).limit(1) : []
    const info: NotificationData = {
      title: content ? contentLabel(content) : null,
      brand: brand?.name ?? null,
      channel: channel ? (channel.handle ? `@${channel.handle.replace(/^@/, '')}` : channel.displayName) : null,
      platform: target.platform,
    }
    const notify = (event: 'published' | 'failed' | 'awaiting_manual', data: NotificationData) =>
      insertNotification(db, { workspaceId: target.workspaceId, event, brandId: content?.brandId, contentId: target.contentId, targetId: target.id, data: { ...info, ...data }, now })
    const log = (level: 'info' | 'warn', code: string, data: Record<string, unknown> = {}) =>
      insertLog(db, { workspaceId: target.workspaceId, source: 'platform', level, code, data: { ...info, contentId: target.contentId, ...data }, refType: 'target', refId: target.id, now })
    const statusEvent = (to: Record<string, unknown>) => db.insert(targetEvents).values({
      id: ulid(now), workspaceId: target.workspaceId, targetId: target.id, event: 'status_changed', source: 'worker',
      fromJson: JSON.stringify({ status: 'awaiting_manual' }), toJson: JSON.stringify(to), actorUserId: null, createdAt: now,
    })

    // The video was posted and TikTok reports it: mark it published without waiting for the account owner.
    if (opts.check && channel && age < MANUAL_EXPIRE_MS && Math.floor(age / 60_000) % (MANUAL_CHECK_EVERY_MS / 60_000) === 0) {
      const [job] = await db.select({ checkpointJson: jobs.checkpointJson }).from(jobs)
        .where(and(eq(jobs.targetId, target.id), eq(jobs.state, 'done'))).orderBy(desc(jobs.createdAt)).limit(1)
      const cp = job?.checkpointJson ? JSON.parse(job.checkpointJson) as { publishId?: string, username?: string } : {}
      const post = cp.publishId ? await opts.check(target, cp.publishId, cp.username ?? null).catch(() => null) : null
      if (post) {
        const next = requireNextStatus('awaiting_manual', 'confirm_manual')
        const done = { platformPostId: post.postId, platformPostUrl: post.postUrl, publishedAt: now }
        await batch(db, [
          db.update(targets).set({ status: next, updatedAt: now, ...done }).where(and(eq(targets.id, target.id), eq(targets.status, 'awaiting_manual'))),
          statusEvent({ status: next, ...done }),
          notify('published', { url: post.postUrl }),
          log('info', 'publish_ok', { url: post.postUrl, postId: post.postId, via: 'inbox' }),
        ])
        result.confirmed++
        continue
      }
    }

    if (age >= MANUAL_EXPIRE_MS) {
      const next = requireNextStatus('awaiting_manual', 'expire')
      const message = 'Video tidak ditandai sudah diposting dalam 24 jam. Kirim ulang kalau masih ingin memposting.'
      await batch(db, [
        db.update(targets).set({ status: next, lastErrorCode: 'manual_expired', lastError: message, updatedAt: now }).where(and(eq(targets.id, target.id), eq(targets.status, 'awaiting_manual'))),
        statusEvent({ status: next, error: 'manual_expired' }),
        notify('failed', { errorCode: 'manual_expired', error: message }),
        log('warn', 'publish_expired'),
      ])
      result.expired++
      continue
    }

    // Reminders that are due and not sent yet. If ticks stopped for a long time, only one gets sent.
    const due = MANUAL_REMINDERS_MS.filter(ms => age >= ms).length
    if (due > (lastReminder.get(target.id) ?? 0)) {
      await batch(db, [notify('awaiting_manual', { reminder: due, caption: content ? tiktokCaption(contentForTarget(content, target)) || null : null, expiresAt: target.updatedAt + MANUAL_EXPIRE_MS })])
      result.reminded++
    }
  }
  return result
}
