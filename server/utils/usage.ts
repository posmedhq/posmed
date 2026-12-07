// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { usageCounters } from '../db/schema'
import type { Db } from '../db/types'

// The monthly billing period starts on the same day of the month as billing_anchor_at. Shorter months
// use their last day, for example an anchor on the 31st becomes 28 or 29 February. Dates are computed in UTC.
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

function anchorDate(year: number, month: number, day: number): { y: number, m: number, d: number } {
  const y = year + Math.floor(month / 12)
  const m = ((month % 12) + 12) % 12
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return { y, m, d: Math.min(day, last) }
}

export function billingPeriod(anchorMs: number, nowMs: number): { start: string, end: string } {
  const day = new Date(anchorMs).getUTCDate()
  const now = new Date(nowMs)
  let start = anchorDate(now.getUTCFullYear(), now.getUTCMonth(), day)
  if (Date.UTC(start.y, start.m, start.d) > nowMs) start = anchorDate(now.getUTCFullYear(), now.getUTCMonth() - 1, day)
  const next = anchorDate(start.y, start.m + 1, day)
  // The period ends the day before the next period starts.
  const end = new Date(Date.UTC(next.y, next.m, next.d) - 86_400_000)
  return { start: ymd(start.y, start.m, start.d), end: ymd(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) }
}

// Usage row for the owner's current period, created if missing. Usage of every workspace owned by the same
// owner is counted in this row.
export async function currentUsage(db: Db, ownerUserId: string, anchorMs: number, nowMs = Date.now()) {
  const { start, end } = billingPeriod(anchorMs, nowMs)
  await db.insert(usageCounters)
    .values({ userId: ownerUserId, periodStart: start, periodEnd: end, updatedAt: nowMs })
    .onConflictDoNothing()
  const [row] = await db.select().from(usageCounters)
    .where(and(eq(usageCounters.userId, ownerUserId), eq(usageCounters.periodStart, start))).limit(1)
  return row!
}
