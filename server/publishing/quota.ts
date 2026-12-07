// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, lt, sql } from 'drizzle-orm'
import { platformQuota } from '../db/schema'
import type { Db } from '../db/types'
import { todayIn, zonedToUtc } from './time'

// YouTube upload allowance per Google project per day. Google has no API to read the remaining quota, so
// Posmed counts it itself, and marks it exhausted when YouTube answers quotaExceeded or uploadLimitExceeded.

export const PACIFIC = 'America/Los_Angeles'
// Unit costs per the YouTube Data API quota revision (videos.insert about 100, thumbnails.set 50, videos.list 1).
export const YOUTUBE_UNITS = { insert: 100, thumbnail: 50, list: 1 }
export const YOUTUBE_DEFAULT_DAILY_UPLOADS = 100

export const pacificDay = (now: number) => todayIn(PACIFIC, now)

// Start of the next Pacific day in UTC milliseconds, when the allowance refills.
export function nextPacificReset(now: number): number {
  const [y, m, d] = pacificDay(now).split('-').map(Number) as [number, number, number]
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
  return zonedToUtc(next, '00:00', PACIFIC)
}

// Reserves one upload. false means today's allowance is used up, and the deferral gets counted.
// Atomic: an upsert guarded by uploads < limit, so two concurrent workers can't go over.
export async function reserveYouTubeUpload(db: Db, project: string, limit: number, now: number, early = false): Promise<boolean> {
  const day = pacificDay(now)
  if (limit <= 0) return false
  const rows = await db.insert(platformQuota)
    .values({ day, platform: 'youtube', project, unitsUsed: YOUTUBE_UNITS.insert, uploads: 1, earlyCount: early ? 1 : 0, updatedAt: now })
    .onConflictDoUpdate({
      target: [platformQuota.day, platformQuota.platform, platformQuota.project],
      set: {
        uploads: sql`${platformQuota.uploads} + 1`,
        unitsUsed: sql`${platformQuota.unitsUsed} + ${YOUTUBE_UNITS.insert}`,
        earlyCount: sql`${platformQuota.earlyCount} + ${early ? 1 : 0}`,
        updatedAt: now,
      },
      setWhere: and(lt(platformQuota.uploads, limit), sql`${platformQuota.exhaustedAt} IS NULL`),
    })
    .returning({ uploads: platformQuota.uploads })
  if (rows.length) return true
  await db.update(platformQuota).set({ deferredCount: sql`${platformQuota.deferredCount} + 1`, updatedAt: now })
    .where(and(eq(platformQuota.day, day), eq(platformQuota.platform, 'youtube'), eq(platformQuota.project, project)))
  return false
}

// Extra units outside uploads, for example thumbnails.set and videos.list.
export async function addYouTubeUnits(db: Db, project: string, units: number, now: number) {
  const day = pacificDay(now)
  await db.insert(platformQuota).values({ day, platform: 'youtube', project, unitsUsed: units, updatedAt: now })
    .onConflictDoUpdate({ target: [platformQuota.day, platformQuota.platform, platformQuota.project], set: { unitsUsed: sql`${platformQuota.unitsUsed} + ${units}`, updatedAt: now } })
}

// YouTube says the quota is exhausted even though Posmed's count isn't: defer every upload for this project until
// reset.
export async function markYouTubeExhausted(db: Db, project: string, now: number) {
  const day = pacificDay(now)
  await db.insert(platformQuota).values({ day, platform: 'youtube', project, exhaustedAt: now, deferredCount: 1, updatedAt: now })
    .onConflictDoUpdate({ target: [platformQuota.day, platformQuota.platform, platformQuota.project], set: { exhaustedAt: now, deferredCount: sql`${platformQuota.deferredCount} + 1`, updatedAt: now } })
}

export async function youtubeUsage(db: Db, project: string, now: number) {
  const [row] = await db.select().from(platformQuota)
    .where(and(eq(platformQuota.day, pacificDay(now)), eq(platformQuota.platform, 'youtube'), eq(platformQuota.project, project))).limit(1)
  return { uploads: row?.uploads ?? 0, unitsUsed: row?.unitsUsed ?? 0, deferred: row?.deferredCount ?? 0, exhausted: !!row?.exhaustedAt, resetAt: nextPacificReset(now) }
}
