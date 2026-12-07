// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, inArray, isNull, lte, lt, ne, or } from 'drizzle-orm'
import { brands, channels, contents, jobs, targetEvents, targets, users, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { ulid } from '../utils/ids'
import { contentLabel, insertLog, insertNotification, type NotificationData } from '../notifications/record'
import { markChannelReauth } from '../notifications/reauth'
import { MANUAL_EXPIRE_MS } from './manual'
import { requireNextStatus, type TargetStatus } from './status'
import { PublishError, type PublishAdapter, type TargetRow } from './types'
import { contentForTarget } from './target-text'
import { ownerEmailVerified } from './email-hold'

// Retry delays for transient errors. The first attempt plus three retries, so at most four tries.
export const RETRY_DELAYS = [60_000, 5 * 60_000, 15 * 60_000]
// A running job locked longer than this is treated as abandoned by a dead worker and goes back to the queue.
export const STALE_LOCK_MS = 10 * 60_000
// Jobs per tick. Cron runs every minute, so a long queue still drains without hitting the Worker time limit.
export const JOBS_PER_TICK = 10

export interface PublishingOptions {
  now?: number
  workerId?: string
  adapterFor: (platform: TargetRow['platform']) => PublishAdapter | null
  limit?: number
  // Hold posts of workspaces whose owner hasn't verified their email. On when an email provider is set up.
  holdUnverified?: boolean
}

export interface PublishingResult {
  recovered: number
  claimed: number
  published: number
  awaitingManual: number
  continued: number
  retried: number
  failed: number
  skipped: number
  held: number
}

function eventValues(target: TargetRow, event: 'status_changed' | 'retried', from: unknown, to: unknown, now: number) {
  return { id: ulid(now), workspaceId: target.workspaceId, targetId: target.id, event, source: 'worker' as const, fromJson: JSON.stringify(from), toJson: JSON.stringify(to), createdAt: now }
}

function normalizeError(err: unknown): PublishError {
  if (err instanceof PublishError) return err
  // Unknown errors are treated as transient: retrying is safer than failing outright.
  const message = err instanceof Error ? err.message : String(err)
  return new PublishError('unexpected', message.slice(0, 500), false)
    .withDetail(err instanceof Error ? { name: err.name, stack: err.stack?.split('\n').slice(0, 6).join('\n') } : String(err))
}

export async function runPublishing(db: Db, opts: PublishingOptions): Promise<PublishingResult> {
  const now = opts.now ?? Date.now()
  const workerId = opts.workerId ?? ulid(now)
  const result: PublishingResult = { recovered: 0, claimed: 0, published: 0, awaitingManual: 0, continued: 0, retried: 0, failed: 0, skipped: 0, held: 0 }

  const recovered = await db.update(jobs).set({ state: 'queued', lockedAt: null, lockedBy: null })
    .where(and(eq(jobs.state, 'running'), lt(jobs.lockedAt, now - STALE_LOCK_MS))).returning({ id: jobs.id, targetId: jobs.targetId })
  result.recovered = recovered.length
  if (recovered.length) {
    const owners = await db.select({ id: targets.id, workspaceId: targets.workspaceId }).from(targets).where(inArray(targets.id, recovered.map(r => r.targetId)))
    const logs = owners.map(o => insertLog(db, { workspaceId: o.workspaceId, source: 'worker', level: 'warn', code: 'job_recovered', refType: 'target', refId: o.id, now }))
    if (logs.length) await batch(db, logs as [typeof logs[number], ...typeof logs])
  }

  // Scheduled targets of paused brands are skipped (their jobs stay queued). Targets already publishing keep going.
  // Suspended teams and teams whose owner is suspended publish nothing at all, their jobs wait until it's lifted.
  const due = await db.select({ id: jobs.id }).from(jobs)
    .innerJoin(targets, eq(targets.id, jobs.targetId))
    .innerJoin(workspaces, eq(workspaces.id, targets.workspaceId))
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .leftJoin(contents, eq(contents.id, targets.contentId))
    .leftJoin(brands, eq(brands.id, contents.brandId))
    .where(and(
      eq(jobs.state, 'queued'),
      lte(jobs.runAt, now),
      or(isNull(brands.pausedAt), ne(targets.status, 'scheduled')),
      isNull(workspaces.suspendedAt),
      isNull(users.suspendedAt),
    ))
    .orderBy(jobs.runAt).limit(opts.limit ?? JOBS_PER_TICK)

  for (const { id } of due) {
    // Locking: only the worker that manages to flip queued to running gets to process this job.
    const [job] = await db.update(jobs).set({ state: 'running', lockedAt: now, lockedBy: workerId })
      .where(and(eq(jobs.id, id), eq(jobs.state, 'queued'))).returning()
    if (!job) continue
    result.claimed++
    try {
      await processJob(db, job, opts, now, result)
    }
    catch (err) {
      // Errors outside the adapter (the database, for example) mustn't stop other jobs in the same tick.
      console.error('[posmed] job gagal diproses', job.id, err instanceof Error ? err.message : err)
      await db.update(jobs).set({ state: 'queued', lockedAt: null, lockedBy: null, runAt: now + RETRY_DELAYS[0]! })
        .where(and(eq(jobs.id, job.id), eq(jobs.state, 'running')))
    }
  }
  return result
}

async function processJob(db: Db, job: typeof jobs.$inferSelect, opts: PublishingOptions, now: number, result: PublishingResult) {
  const [target] = await db.select().from(targets).where(eq(targets.id, job.targetId)).limit(1)
  // Target cancelled or no longer waiting to be sent: skip this job.
  if (!target || !['scheduled', 'publishing'].includes(target.status)) {
    await db.update(jobs).set({ state: 'cancelled', finishedAt: now, lockedAt: null }).where(eq(jobs.id, job.id))
    result.skipped++
    return
  }

  if (target.status === 'scheduled' && opts.holdUnverified && !await ownerEmailVerified(db, target.workspaceId)) {
    const held = requireNextStatus('scheduled', 'block')
    await batch(db, [
      db.update(targets).set({ status: held, updatedAt: now }).where(eq(targets.id, target.id)),
      db.update(jobs).set({ state: 'cancelled', finishedAt: now, lockedAt: null }).where(eq(jobs.id, job.id)),
      db.insert(targetEvents).values(eventValues(target, 'status_changed', { status: 'scheduled' }, { status: held }, now)),
      insertLog(db, { workspaceId: target.workspaceId, source: 'worker', level: 'warn', code: 'email_unverified', refType: 'target', refId: target.id, now }),
    ])
    result.held++
    return
  }

  let current: TargetRow = target
  // The latest checkpoint, including one the adapter saved mid-step, carries over to the next attempt.
  let latestCheckpoint = job.checkpointJson
  if (target.status === 'scheduled') {
    const next = requireNextStatus('scheduled', 'start')
    await batch(db, [
      db.update(targets).set({ status: next, attempts: job.attempt, updatedAt: now }).where(eq(targets.id, target.id)),
      db.insert(targetEvents).values(eventValues(target, 'status_changed', { status: 'scheduled' }, { status: next, attempt: job.attempt }, now)),
    ])
    current = { ...target, status: next, attempts: job.attempt }
  }
  else if (target.attempts !== job.attempt) {
    await db.update(targets).set({ attempts: job.attempt, updatedAt: now }).where(eq(targets.id, target.id))
  }

  const [content] = await db.select().from(contents).where(eq(contents.id, current.contentId)).limit(1)
  const [channel] = current.channelId ? await db.select().from(channels).where(eq(channels.id, current.channelId)).limit(1) : []
  const [brand] = content?.brandId ? await db.select({ name: brands.name }).from(brands).where(eq(brands.id, content.brandId)).limit(1) : []
  // Data for notifications and logs, copied so it stays readable even if the content or account is deleted later.
  const info: NotificationData = {
    title: content ? contentLabel(content) : null,
    brand: brand?.name ?? null,
    channel: channel ? (channel.handle ? `@${channel.handle.replace(/^@/, '')}` : channel.displayName) : null,
    platform: current.platform,
  }
  // at is set for notifications that should only appear later, for example a YouTube video going live via publishAt.
  const notify = (event: 'published' | 'failed' | 'awaiting_manual', data: NotificationData, at = now) =>
    insertNotification(db, { workspaceId: current.workspaceId, event, brandId: content?.brandId, contentId: current.contentId, targetId: current.id, data: { ...info, ...data }, now: at })
  const log = (level: 'info' | 'warn' | 'error', code: string, data: Record<string, unknown>) =>
    insertLog(db, { workspaceId: current.workspaceId, source: 'platform', level, code, data: { ...info, contentId: current.contentId, attempt: job.attempt, ...data }, refType: 'target', refId: current.id, now })

  try {
    if (!content) throw new PublishError('content_missing', 'Konten tidak ditemukan.', true)
    if (content.mediaDeletedAt) throw new PublishError('media_deleted', 'File video sudah dihapus dari penyimpanan.', true)
    if (!channel) throw new PublishError('channel_missing', 'Akun sosmed sudah diputus.', true)
    if (channel.status !== 'active') throw new PublishError('channel_reauth_required', 'Akun sosmed perlu dihubungkan ulang.', true)
    const adapter = opts.adapterFor(current.platform)
    if (!adapter) throw new PublishError('adapter_unavailable', `Pengiriman ke ${current.platform} belum tersedia.`, true)

    const checkpoint = job.checkpointJson ? JSON.parse(job.checkpointJson) as Record<string, unknown> : null
    const saveCheckpoint = async (cp: Record<string, unknown>) => {
      latestCheckpoint = JSON.stringify(cp)
      await db.update(jobs).set({ checkpointJson: latestCheckpoint }).where(eq(jobs.id, job.id))
    }
    // This account's own text overrides the platform text before it goes to the adapter.
    const step = await adapter.step({ target: current, content: contentForTarget(content, current), channel, checkpoint, attempt: job.attempt, now, saveCheckpoint })
    const noticeLog = step.notice ? [log(step.notice.level, step.notice.code, step.notice.data ?? {})] : []

    if (step.kind === 'continue') {
      await batch(db, [
        db.update(jobs).set({ state: 'queued', runAt: now + step.delayMs, checkpointJson: JSON.stringify(step.checkpoint), lockedAt: null, lockedBy: null })
          .where(eq(jobs.id, job.id)),
        ...noticeLog,
      ])
      result.continued++
      return
    }
    const next: TargetStatus = requireNextStatus('publishing', step.kind === 'published' ? 'succeed' : 'await_manual')
    // Published later by the platform (YouTube publishAt): publish time and its notification follow the scheduled time.
    const publishedAt = step.kind === 'published' ? Math.max(now, step.publishedAt ?? now) : now
    const done = step.kind === 'published'
      ? { platformPostId: step.postId, platformPostUrl: step.postUrl, publishedAt, warningCode: step.warning?.code ?? null, warning: step.warning?.message ?? null }
      : {}
    await batch(db, [
      db.update(jobs).set({ state: 'done', finishedAt: now, lockedAt: null }).where(eq(jobs.id, job.id)),
      db.update(targets).set({ status: next, lastErrorCode: null, lastError: null, updatedAt: now, ...done }).where(eq(targets.id, current.id)),
      db.insert(targetEvents).values(eventValues(current, 'status_changed', { status: 'publishing' }, { status: next, ...done }, now)),
      step.kind === 'published'
        ? notify('published', { url: step.postUrl ?? null, ...(step.warning ? { warning: step.warning.message } : {}) }, publishedAt)
        : notify('awaiting_manual', { caption: step.caption ?? null, expiresAt: now + MANUAL_EXPIRE_MS }),
      step.kind !== 'published'
        ? log('info', 'publish_awaiting_manual', {})
        : publishedAt > now
          ? log('info', 'publish_scheduled', { url: step.postUrl ?? null, postId: step.postId, publishAt: publishedAt })
          : log('info', 'publish_ok', { url: step.postUrl ?? null, postId: step.postId }),
      ...(step.kind === 'published' && step.warning ? [log('warn', 'publish_warning', { warningCode: step.warning.code, warning: step.warning.message })] : []),
      ...noticeLog,
    ])
    if (next === 'published') result.published++
    else result.awaitingManual++
  }
  catch (err) {
    const error = normalizeError(err)
    // The platform rejected the token while publishing: mark the account as needing reconnection (with a notification),
    // so the other schedules on this account don't fail one by one with no explanation.
    if (error.code === 'channel_reauth_required' && channel?.status === 'active') {
      await markChannelReauth(db, channel.id, error.message, now).catch(() => {})
    }
    const retry = !error.permanent && job.attempt <= RETRY_DELAYS.length
    const message = error.message.slice(0, 500)
    // Raw platform response for the error detail modal, truncated to keep the log row small.
    const raw = error.detail === undefined ? {} : { detail: JSON.stringify(error.detail).slice(0, 4000) }
    const failJob = db.update(jobs).set({ state: 'failed', errorCode: error.code, error: message, finishedAt: now, lockedAt: null }).where(eq(jobs.id, job.id))
    if (retry) {
      const runAt = now + RETRY_DELAYS[job.attempt - 1]!
      await batch(db, [
        failJob,
        // Carry the checkpoint over so the next attempt resumes the same upload session instead of creating a
        // duplicate.
        db.insert(jobs).values({ id: ulid(now), targetId: current.id, runAt, state: 'queued', attempt: job.attempt + 1, checkpointJson: latestCheckpoint, createdAt: now }),
        db.update(targets).set({ lastErrorCode: error.code, lastError: message, updatedAt: now }).where(eq(targets.id, current.id)),
        db.insert(targetEvents).values(eventValues(current, 'retried', { attempt: job.attempt, error: error.code }, { attempt: job.attempt + 1, runAt }, now)),
        log('warn', 'publish_retry', { errorCode: error.code, error: message, runAt, ...raw }),
      ])
      result.retried++
      return
    }
    const next = requireNextStatus('publishing', 'fail')
    await batch(db, [
      failJob,
      db.update(targets).set({ status: next, lastErrorCode: error.code, lastError: message, updatedAt: now }).where(eq(targets.id, current.id)),
      db.insert(targetEvents).values(eventValues(current, 'status_changed', { status: 'publishing' }, { status: next, error: error.code }, now)),
      notify('failed', { errorCode: error.code, error: message }),
      log('error', 'publish_failed', { errorCode: error.code, error: message, ...raw }),
    ])
    result.failed++
  }
}

// Jobs still waiting for a given target, used when the target is cancelled or rescheduled.
export function cancelQueuedJobs(db: Db, targetIds: string[], now = Date.now()) {
  return db.update(jobs).set({ state: 'cancelled', finishedAt: now }).where(and(inArray(jobs.targetId, targetIds), eq(jobs.state, 'queued')))
}
