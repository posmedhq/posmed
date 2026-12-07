// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gte, inArray, lt } from 'drizzle-orm'
import { contents, jobs, targetEvents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { ulid } from '../utils/ids'
import { cancelQueuedJobs } from './engine'
import { missingText } from './contents'
import { isEditable, nextStatus, type TargetAction } from './status'
import { DEFAULT_SCHEDULE_HORIZON_DAYS, jobRunAt, maxScheduleAt } from './time'
import type { TargetRow } from './types'
import { checkPostQuota } from './plan-quota'

// Target operations from the dashboard and API: reschedule, cancel, retry, and schedule a draft.
// All go through the state machine, and queued jobs are adjusted in the same batch.

export type TargetOpResult = { ok: true, target: TargetRow } | { ok: false, status: number, code: string, fields?: Record<string, string> }
type Source = 'manual' | 'drag' | 'bulk_shift' | 'api'

async function load(db: Db, workspaceId: string, targetId: string) {
  const [row] = await db.select().from(targets).where(and(eq(targets.id, targetId), eq(targets.workspaceId, workspaceId))).limit(1)
  return row ?? null
}

function event(target: TargetRow, kind: 'rescheduled' | 'status_changed' | 'retried' | 'cancelled', source: Source, from: unknown, to: unknown, actor: string | null, now: number) {
  return { id: ulid(now), workspaceId: target.workspaceId, targetId: target.id, event: kind, source, fromJson: JSON.stringify(from), toJson: JSON.stringify(to), actorUserId: actor, createdAt: now }
}

const newJob = (targetId: string, runAt: number, now: number) => ({ id: ulid(now), targetId, runAt, state: 'queued' as const, attempt: 1, createdAt: now })

export async function rescheduleTarget(db: Db, workspaceId: string, targetId: string, scheduledAt: number, actor: string | null, source: Source = 'manual', now = Date.now(), horizonDays = DEFAULT_SCHEDULE_HORIZON_DAYS): Promise<TargetOpResult> {
  const target = await load(db, workspaceId, targetId)
  if (!target) return { ok: false, status: 404, code: 'not_found' }
  if (!isEditable(target.status)) return { ok: false, status: 409, code: 'target_locked' }
  if (!Number.isInteger(scheduledAt) || scheduledAt < now - 60_000) return { ok: false, status: 422, code: 'time_in_past' }
  if (scheduledAt > maxScheduleAt(horizonDays, now)) return { ok: false, status: 422, code: 'time_too_far' }
  // Moving a counted post into another day or billing period has to fit there. Drafts count once they're scheduled.
  if (target.status === 'scheduled' || target.status === 'blocked_unverified') {
    const quota = await checkPostQuota(db, workspaceId, [{ scheduledAt, platform: target.platform }], [target.id])
    if (quota) return { ok: false, status: 403, code: quota.code }
  }
  const queries = [
    db.update(targets).set({ scheduledAt, updatedAt: now }).where(eq(targets.id, target.id)),
    db.insert(targetEvents).values(event(target, 'rescheduled', source, { scheduledAt: target.scheduledAt }, { scheduledAt }, actor, now)),
  ] as const
  // A scheduled target always has exactly one queued job, so the old job is replaced by a new one at the new time.
  await batch(db, target.status === 'scheduled'
    ? [...queries, cancelQueuedJobs(db, [target.id], now), db.insert(jobs).values(newJob(target.id, jobRunAt(target.platform, scheduledAt, now), now))]
    : [...queries])
  return { ok: true, target: { ...target, scheduledAt, updatedAt: now } }
}

async function transition(db: Db, workspaceId: string, targetId: string, action: TargetAction, actor: string | null, now: number): Promise<TargetOpResult> {
  const target = await load(db, workspaceId, targetId)
  if (!target) return { ok: false, status: 404, code: 'not_found' }
  const next = nextStatus(target.status, action)
  if (!next) return { ok: false, status: 409, code: 'invalid_transition' }
  // A draft whose time has passed must be rescheduled first, so it doesn't suddenly go out.
  if (action === 'schedule' && target.scheduledAt < now - 60_000) return { ok: false, status: 422, code: 'time_in_past' }
  // A video already removed by retention can't be sent again.
  if (action === 'schedule' || action === 'retry') {
    const [media] = await db.select({ deletedAt: contents.mediaDeletedAt }).from(contents).where(eq(contents.id, target.contentId)).limit(1)
    if (media?.deletedAt) return { ok: false, status: 409, code: 'media_deleted' }
  }
  // Drafts may be saved without text, so required text is checked when scheduling.
  if (action === 'schedule') {
    const [content] = await db.select().from(contents).where(eq(contents.id, target.contentId)).limit(1)
    const missing = content ? missingText(content, target) : 'text'
    if (missing) return { ok: false, status: 422, code: 'invalid_input', fields: { [missing]: 'required' } }
  }
  // Retry runs the target now, since its original time has passed.
  const runAt = action === 'retry' ? now : jobRunAt(target.platform, target.scheduledAt, now)
  const scheduledAt = action === 'retry' ? Math.max(target.scheduledAt, now) : target.scheduledAt
  // A draft being scheduled or a failed post being retried starts counting toward the plan quota again.
  if (next === 'scheduled') {
    const quota = await checkPostQuota(db, workspaceId, [{ scheduledAt, platform: target.platform }], [target.id])
    if (quota) return { ok: false, status: 403, code: quota.code }
  }
  const kind = action === 'cancel' ? 'cancelled' : action === 'retry' ? 'retried' : 'status_changed'
  const base = [
    db.update(targets).set({
      status: next,
      scheduledAt,
      updatedAt: now,
      ...(action === 'retry' ? { attempts: 0, lastErrorCode: null, lastError: null } : {}),
      // Marked as posted from the dashboard. The post link is unknown because it was posted on the phone.
      ...(action === 'confirm_manual' ? { publishedAt: now, manualConfirmedAt: now } : {}),
    }).where(eq(targets.id, target.id)),
    db.insert(targetEvents).values(event(target, kind, 'manual', { status: target.status }, { status: next }, actor, now)),
  ] as const
  const extra = next === 'scheduled'
    ? [cancelQueuedJobs(db, [target.id], now), db.insert(jobs).values(newJob(target.id, runAt, now))]
    : next === 'cancelled' ? [cancelQueuedJobs(db, [target.id], now)] : []
  await batch(db, [...base, ...extra])
  return { ok: true, target: { ...target, status: next, scheduledAt, updatedAt: now } }
}

export const cancelTarget = (db: Db, ws: string, id: string, actor: string | null, now = Date.now()) => transition(db, ws, id, 'cancel', actor, now)
export const retryTarget = (db: Db, ws: string, id: string, actor: string | null, now = Date.now()) => transition(db, ws, id, 'retry', actor, now)
export const confirmManual = (db: Db, ws: string, id: string, actor: string | null, now = Date.now()) => transition(db, ws, id, 'confirm_manual', actor, now)
export const scheduleDraft = (db: Db, ws: string, id: string, actor: string | null, now = Date.now()) => transition(db, ws, id, 'schedule', actor, now)

// Schedules all drafts of one content. Failures (time passed, missing text) are returned per target, the rest still
// get scheduled.
export async function scheduleAllDrafts(db: Db, workspaceId: string, contentId: string, actor: string | null, now = Date.now()) {
  const drafts = await db.select({ id: targets.id }).from(targets)
    .where(and(eq(targets.workspaceId, workspaceId), eq(targets.contentId, contentId), eq(targets.status, 'draft')))
  const scheduled: string[] = []
  const failed: { targetId: string, code: string, fields?: Record<string, string> }[] = []
  for (const { id } of drafts) {
    const res = await scheduleDraft(db, workspaceId, id, actor, now)
    if (res.ok) scheduled.push(id)
    else failed.push({ targetId: id, code: res.code, ...(res.fields ? { fields: res.fields } : {}) })
  }
  return { scheduled, failed }
}

// Bulk shift from Jadwal: every unsent target (draft, scheduled, awaiting verification) in the time range and
// brand or platform filter moves by some number of days, keeping the time of day. Targets that would land in the
// past or beyond the plan limit are skipped and returned with a reason. dryRun only counts.
export interface ShiftOptions {
  days: number
  from: number
  to?: number | null
  brandId?: string | null
  platforms?: string[] | null
  dryRun?: boolean
}

export async function shiftTargets(db: Db, workspaceId: string, opts: ShiftOptions, actor: string | null, now = Date.now(), horizonDays?: number) {
  const where = [
    eq(targets.workspaceId, workspaceId),
    inArray(targets.status, ['draft', 'scheduled', 'blocked_unverified']),
    gte(targets.scheduledAt, Math.max(opts.from, now)),
  ]
  if (opts.to) where.push(lt(targets.scheduledAt, opts.to))
  if (opts.platforms?.length) where.push(inArray(targets.platform, opts.platforms as TargetRow['platform'][]))
  const rows = await db.select({ id: targets.id, scheduledAt: targets.scheduledAt }).from(targets)
    .innerJoin(contents, eq(contents.id, targets.contentId))
    .where(and(...where, ...(opts.brandId ? [eq(contents.brandId, opts.brandId)] : [])))
  const delta = opts.days * 86_400_000
  if (opts.dryRun) return { count: rows.length, shifted: [] as string[], skipped: [] as { targetId: string, code: string }[] }
  const shifted: string[] = []
  const skipped: { targetId: string, code: string }[] = []
  for (const r of rows) {
    const res = await rescheduleTarget(db, workspaceId, r.id, r.scheduledAt + delta, actor, 'bulk_shift', now, horizonDays)
    if (res.ok) shifted.push(r.id)
    else skipped.push({ targetId: r.id, code: res.code })
  }
  return { count: rows.length, shifted, skipped }
}
