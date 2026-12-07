// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Posts wait for a verified email. When email is set up (always in the cloud), a scheduled target whose workspace
// owner hasn't verified their email is put on hold (blocked_unverified) at send time instead of going out. Everything
// before that still works: connecting accounts, uploading, scheduling. Once the owner verifies, held targets go back to
// scheduled. Those whose time already passed move to the next full hour, so nothing goes out late in a burst.
import { and, eq, inArray } from 'drizzle-orm'
import { jobs, targetEvents, targets, users, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { ulid } from '../utils/ids'
import { requireNextStatus } from './status'
import { jobRunAt } from './time'

const HOUR = 60 * 60 * 1000

export async function ownerEmailVerified(db: Db, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({ verifiedAt: users.emailVerifiedAt }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId)).where(eq(workspaces.id, workspaceId)).limit(1)
  return !!row?.verifiedAt
}

// Puts held targets of every workspace this user owns back on the schedule. Returns how many.
export async function releaseHeldTargets(db: Db, userId: string, now = Date.now()): Promise<number> {
  const owned = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerUserId, userId))
  if (!owned.length) return 0
  const held = await db.select().from(targets)
    .where(and(inArray(targets.workspaceId, owned.map(w => w.id)), eq(targets.status, 'blocked_unverified')))
  if (!held.length) return 0
  const next = requireNextStatus('blocked_unverified', 'unblock')
  const nextHour = Math.ceil(now / HOUR) * HOUR
  const queries = held.flatMap((t) => {
    const scheduledAt = t.scheduledAt > now ? t.scheduledAt : nextHour
    return [
      db.update(targets).set({ status: next, scheduledAt, updatedAt: now }).where(and(eq(targets.id, t.id), eq(targets.status, 'blocked_unverified'))),
      db.insert(jobs).values({ id: ulid(now), targetId: t.id, runAt: jobRunAt(t.platform, scheduledAt, now), state: 'queued', attempt: 1, createdAt: now }),
      db.insert(targetEvents).values({ id: ulid(now), workspaceId: t.workspaceId, targetId: t.id, event: 'status_changed', source: 'worker', fromJson: JSON.stringify({ status: t.status, scheduledAt: t.scheduledAt }), toJson: JSON.stringify({ status: next, scheduledAt }), createdAt: now }),
    ]
  })
  // Any job still queued for these targets is dropped first, so each one ends up with exactly one fresh job.
  const stale = db.update(jobs).set({ state: 'cancelled', finishedAt: now }).where(and(inArray(jobs.targetId, held.map(t => t.id)), eq(jobs.state, 'queued')))
  await batch(db, [stale, ...queries])
  return held.length
}
