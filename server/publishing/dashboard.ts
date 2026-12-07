// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, count, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import { brands, channels, contents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { loadTargetsByStatus } from './views'
import { pausedBrands } from './brand-pause'

// Summary for Beranda: headline numbers, targets that need user action, and when the last video came in.
// This week's calendar and video stock are computed in the browser from /api/schedule, since they need the team
// time zone.

const DAY = 86_400_000

export async function loadDashboard(db: Db, workspaceId: string, now = Date.now()) {
  const ws = eq(targets.workspaceId, workspaceId)
  const countWhere = async (...where: Parameters<typeof and>) =>
    (await db.select({ n: count() }).from(targets).where(and(ws, ...where)))[0]?.n ?? 0

  const [upcoming, manual, failed, attention, [last], [channelCount], [brandCount], paused] = await Promise.all([
    countWhere(inArray(targets.status, ['scheduled', 'publishing']), gte(targets.scheduledAt, now), lt(targets.scheduledAt, now + 7 * DAY)),
    countWhere(eq(targets.status, 'awaiting_manual')),
    countWhere(inArray(targets.status, ['failed', 'expired'])),
    // TikTok inbox items come first, because they have a deadline.
    loadTargetsByStatus(db, workspaceId, ['awaiting_manual', 'failed', 'expired'], 20),
    db.select({ at: contents.createdAt }).from(contents).where(eq(contents.workspaceId, workspaceId)).orderBy(desc(contents.createdAt)).limit(1),
    db.select({ n: count() }).from(channels).where(eq(channels.workspaceId, workspaceId)),
    db.select({ n: count() }).from(brands).where(eq(brands.workspaceId, workspaceId)),
    pausedBrands(db, workspaceId),
  ])
  attention.sort((a, b) => Number(b.status === 'awaiting_manual') - Number(a.status === 'awaiting_manual') || a.scheduledAt - b.scheduledAt)

  return {
    counts: { upcoming, manual, failed },
    attention,
    // Paused brands, so nobody forgets to resume them.
    pausedBrands: paused,
    lastContentAt: last?.at ?? null,
    setup: { channels: channelCount?.n ?? 0, brands: brandCount?.n ?? 0 },
  }
}
