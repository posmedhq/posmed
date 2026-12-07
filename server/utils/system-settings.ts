// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, gt, isNull, lte, or } from 'drizzle-orm'
import { announcements, systemSettings } from '../db/schema'
import type { Db } from '../db/types'

// Small instance-wide values in system_settings, stored as JSON.
export const WORKER_HEARTBEAT_KEY = 'worker.heartbeat'
export interface Announcement { id?: string, text: { id: string, en: string }, tone: 'info' | 'warn', until: number | null }

export async function readSetting<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select({ valueJson: systemSettings.valueJson }).from(systemSettings).where(eq(systemSettings.key, key)).limit(1)
  if (!row?.valueJson) return null
  try {
    return JSON.parse(row.valueJson) as T
  }
  catch {
    return null
  }
}

export async function saveSetting(db: Db, key: string, value: unknown, updatedBy: string | null, now = Date.now()) {
  const valueJson = value === null ? null : JSON.stringify(value)
  await db.insert(systemSettings).values({ key, valueJson, updatedBy, updatedAt: now })
    .onConflictDoUpdate({ target: systemSettings.key, set: { valueJson, updatedBy, updatedAt: now } })
}

// The banner on every app page: the newest announcement that has started and hasn't ended or been stopped. Written
// by the instance admin (the cloud console), kept in the announcements table as a history.
export async function activeAnnouncement(db: Db, now = Date.now()): Promise<Announcement | null> {
  const [row] = await db.select().from(announcements)
    .where(and(lte(announcements.startsAt, now), isNull(announcements.stoppedAt), or(isNull(announcements.endsAt), gt(announcements.endsAt, now))))
    .orderBy(desc(announcements.startsAt), desc(announcements.createdAt))
    .limit(1)
  return row ? { id: row.id, text: { id: row.textId, en: row.textEn }, tone: row.tone, until: row.endsAt } : null
}
