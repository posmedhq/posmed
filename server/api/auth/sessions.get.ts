// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { sessions } from '../../db/schema'

// The user's active sessions, for the "Pengaturan › Sesi aktif" page.
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event)
  const rows = await getDb(event)
    .select({ id: sessions.idHash, userAgent: sessions.userAgent, ip: sessions.ip, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.userId, auth.user.id), isNull(sessions.revokedAt), gt(sessions.expiresAt, Date.now())))
    .orderBy(desc(sessions.lastSeenAt))
  return { sessions: rows.map(s => ({ ...s, current: s.id === auth.sessionId })) }
})
