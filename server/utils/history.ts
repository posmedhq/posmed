// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq, sql } from 'drizzle-orm'
import { planLimits, users, workspaces } from '../db/schema'
import type { Db } from '../db/types'

const DAY = 86_400_000

// Oldest time the Riwayat sistem page may show for a workspace. Two limits, the later one wins:
// - the window of the owner's current plan (plan_limits.history_days), and
// - workspaces.history_hidden_before, which only moves forward. Once an entry falls out of the window it stays
//   hidden, as if deleted, even if the team upgrades later. The row itself is kept a year for audit.
// null means nothing is hidden (CE, which has no plan limit).
export async function historyVisibleSince(db: Db, workspaceId: string, now = Date.now()): Promise<number | null> {
  const [row] = await db.select({ days: planLimits.historyDays, hidden: workspaces.historyHiddenBefore }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .leftJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!row) return null
  const floor = Math.max(row.days ? now - row.days * DAY : 0, row.hidden ?? 0)
  return floor > 0 ? floor : null
}

// Moves every workspace's hidden-before mark up to its current plan window. Runs with the hourly cleanup, so the mark
// keeps moving even when nobody opens the page, and an upgrade can't bring back entries that were already hidden.
export async function advanceHistoryHidden(db: Db, now = Date.now()) {
  await db.run(sql`
    UPDATE workspaces SET history_hidden_before = (
      SELECT MAX(COALESCE(workspaces.history_hidden_before, 0), ${now} - p.history_days * ${DAY})
      FROM users u JOIN plan_limits p ON p.plan = u.plan
      WHERE u.id = workspaces.owner_user_id
    )
    WHERE EXISTS (
      SELECT 1 FROM users u JOIN plan_limits p ON p.plan = u.plan
      WHERE u.id = workspaces.owner_user_id AND p.history_days IS NOT NULL
    )`)
}
