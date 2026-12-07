// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gt, isNull } from 'drizzle-orm'
import { emailTokens, users } from '../../db/schema'

// Signs an instance admin in as a user, to see what they see while helping. Only an admin tool writes these tokens
// (the cloud console, valid two minutes, single use), CE has none. The session lasts an hour and the app shows a
// banner to the admin the whole time. The visit is recorded in the console's own audit log, not in the user's history.
export default defineEventHandler(async (event) => {
  const token = String(getQuery(event).token ?? '')
  if (!token || token.length > 100) throw apiError(400, 'invalid_token')
  const db = getDb(event)
  const now = Date.now()
  const [row] = await db.select({ id: emailTokens.id, userId: emailTokens.userId }).from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, await sha256Hex(token)), eq(emailTokens.purpose, 'impersonate'), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
    .limit(1)
  if (!row) throw apiError(400, 'invalid_token')
  const used = await db.update(emailTokens).set({ usedAt: now }).where(and(eq(emailTokens.id, row.id), isNull(emailTokens.usedAt))).returning({ id: emailTokens.id })
  if (!used.length) throw apiError(400, 'invalid_token')
  const [user] = await db.select({ suspendedAt: users.suspendedAt }).from(users).where(eq(users.id, row.userId)).limit(1)
  if (!user || user.suspendedAt) throw apiError(403, 'account_suspended')

  await createSession(event, row.userId, false, 'impersonate')
  return sendRedirect(event, '/', 302)
})
