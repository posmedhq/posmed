// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { sql } from 'drizzle-orm'
import type { Db } from '../db/types'
import { advanceHistoryHidden } from '../utils/history'

// Notifications are kept 90 days. Riwayat sistem is kept a full year for every plan, so there's always a trail to
// audit. The plan only limits how far back the Riwayat sistem page shows (see server/utils/history.ts). To the user an
// entry past the plan window is gone for good, an upgrade doesn't bring it back, but the row stays for audit.
export const NOTIFICATION_KEEP_DAYS = 90
export const LOG_KEEP_DAYS = 365
const DAY = 86_400_000
// Capped per call so one tick doesn't run too long. The rest gets deleted in the next hour.
const LIMIT = 1000

export async function cleanupNotifications(db: Db, now = Date.now()) {
  await db.run(sql`DELETE FROM notifications WHERE id IN (SELECT id FROM notifications WHERE created_at < ${now - NOTIFICATION_KEEP_DAYS * DAY} LIMIT ${LIMIT})`)
  await db.run(sql`DELETE FROM system_logs WHERE id IN (SELECT id FROM system_logs WHERE created_at < ${now - LOG_KEEP_DAYS * DAY} LIMIT ${LIMIT})`)
  await advanceHistoryHidden(db, now)
}
