// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { rateLimits, sessions, systemSettings, workspaceInvites } from '../db/schema'
import type { Db } from '../db/types'
import { changes } from '../db/helpers'

// Per-minute scheduled work, called by the Cron Trigger on Workers and a Nitro scheduled task on Docker.
// Cleans up expired data and records the last run time for "Status sistem".
// Post delivery lives in server/publishing/engine.ts and is called by the posmed:tick task after this.
const DAY = 24 * 60 * 60 * 1000
// Expired sessions and invites are kept 30 days so they can still be traced, then deleted.
const KEEP = 30 * DAY

export interface SchedulerResult {
  rateLimits: number
  sessions: number
  invites: number
}

export async function runScheduler(db: Db, now = Date.now()): Promise<SchedulerResult> {
  const expiredLimits = await db.delete(rateLimits).where(lt(rateLimits.resetAt, now))
  const oldSessions = await db.delete(sessions).where(or(
    lt(sessions.expiresAt, now - KEEP),
    and(isNotNull(sessions.revokedAt), lt(sessions.revokedAt, now - KEEP)),
  ))
  const oldInvites = await db.delete(workspaceInvites).where(and(isNull(workspaceInvites.acceptedAt), lt(workspaceInvites.expiresAt, now - KEEP)))
  await db.insert(systemSettings)
    .values({ key: 'scheduler.last_run_at', valueJson: JSON.stringify(now), updatedBy: 'scheduler', updatedAt: now })
    .onConflictDoUpdate({ target: systemSettings.key, set: { valueJson: JSON.stringify(now), updatedAt: now } })
  return { rateLimits: changes(expiredLimits) ?? 0, sessions: changes(oldSessions) ?? 0, invites: changes(oldInvites) ?? 0 }
}
