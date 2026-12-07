// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gte, ne, sql } from 'drizzle-orm'
import { targets } from '../db/schema'
import type { Db } from '../db/types'

const DAY_MS = 24 * 60 * 60_000

// Facebook API Reels limit per Page per rolling 24 hours (30, per the Reels publishing docs). Meta asks apps
// to count it themselves, scheduled ones included. We count this Page's targets that were sent to Facebook
// in the last 24 hours, using updated_at as the send time.
// null means a slot is free, a number is when the oldest slot passes 24 hours.
export async function facebookNextSlot(db: Db, channelId: string, exceptTargetId: string, limit: number, now: number): Promise<number | null> {
  const [row] = await db.select({ n: sql<number>`count(*)`, oldest: sql<number | null>`min(${targets.updatedAt})` })
    .from(targets)
    .where(and(eq(targets.channelId, channelId), eq(targets.status, 'published'), ne(targets.id, exceptTargetId), gte(targets.updatedAt, now - DAY_MS)))
  if (!row || row.n < limit) return null
  return (row.oldest ?? now) + DAY_MS
}

// TikTok inbox limit: 5 pending deliveries per 24 hours per account (Upload video docs). We count this account's
// targets still waiting for the Post tap that were sent in the last 24 hours.
export const TIKTOK_INBOX_LIMIT = 5

export async function tiktokInboxNextSlot(db: Db, channelId: string, exceptTargetId: string, now: number): Promise<number | null> {
  const [row] = await db.select({ n: sql<number>`count(*)`, oldest: sql<number | null>`min(${targets.updatedAt})` })
    .from(targets)
    .where(and(eq(targets.channelId, channelId), eq(targets.status, 'awaiting_manual'), ne(targets.id, exceptTargetId), gte(targets.updatedAt, now - DAY_MS)))
  if (!row || row.n < TIKTOK_INBOX_LIMIT) return null
  return (row.oldest ?? now) + DAY_MS
}
