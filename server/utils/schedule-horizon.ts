// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { planLimits, users, workspaces } from '../db/schema'
import type { H3Event } from 'h3'
import { DEFAULT_SCHEDULE_HORIZON_DAYS } from '../publishing/time'

// Scheduling horizon for a workspace: schedule_horizon_days from the owner's plan. Unlimited plans (CE) use
// POSMED_SCHEDULE_HORIZON_DAYS, default 365 days.
export async function scheduleHorizonDays(event: H3Event, workspaceId: string): Promise<number> {
  const [row] = await getDb(event).select({ days: planLimits.scheduleHorizonDays }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (row?.days) return row.days
  return Number(readEnv(event, 'POSMED_SCHEDULE_HORIZON_DAYS')) || DEFAULT_SCHEDULE_HORIZON_DAYS
}
