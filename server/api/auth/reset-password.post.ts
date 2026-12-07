// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gt, isNull } from 'drizzle-orm'
import { emailTokens, sessions, users } from '../../db/schema'
import { batch } from '../../db/helpers'

// Resets the password from the email link. The link is single use, and every active session is revoked so anyone
// who got in with the old password is signed out too.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const token = typeof body.token === 'string' ? body.token : ''
  const password = typeof body.password === 'string' ? body.password : ''

  const ip = clientIp(event) ?? 'unknown'
  const limit = await consumeRateLimit(db, `reset:ip:${ip}`, LIMITS.resetIp.limit, LIMITS.resetIp.window)
  if (!limit.ok) {
    setResponseHeader(event, 'Retry-After', limit.retryAfter)
    throw apiError(429, 'rate_limited', { retryAfter: limit.retryAfter })
  }

  const now = Date.now()
  const [row] = token
    ? await db.select({ id: emailTokens.id, userId: emailTokens.userId, email: users.email, name: users.name }).from(emailTokens)
        .innerJoin(users, eq(users.id, emailTokens.userId))
        .where(and(eq(emailTokens.tokenHash, await sha256Hex(token)), eq(emailTokens.purpose, 'reset_password'), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
        .limit(1)
    : []
  if (!row) throw apiError(410, 'reset_link_invalid')

  const problem = passwordProblem(password, { email: row.email, name: row.name })
  if (problem) throw apiError(422, 'invalid_input', { fields: { password: problem } })

  // Claim the token first, so two requests racing with the same link can't both change the password.
  const claimed = await db.update(emailTokens).set({ usedAt: now })
    .where(and(eq(emailTokens.id, row.id), isNull(emailTokens.usedAt))).returning({ id: emailTokens.id })
  if (!claimed.length) throw apiError(410, 'reset_link_invalid')
  const passwordHash = await hashPassword(password, passwordPepper(event))
  await batch(db, [
    db.update(users).set({ passwordHash }).where(eq(users.id, row.userId)),
    db.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, row.userId), isNull(sessions.revokedAt))),
  ])
  await clearRateLimit(db, `login:email:${row.email}`)
  return { ok: true, email: row.email }
})
