// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../db/schema'

// Change password. The current password is required, and every other session is revoked on success.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const limited = await consumeRateLimit(db, `password:user:${auth.user.id}`, LIMITS.loginEmail.limit, LIMITS.loginEmail.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })

  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : ''
  const next = typeof body.newPassword === 'string' ? body.newPassword : ''
  const pepper = passwordPepper(event)
  const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, auth.user.id)).limit(1)
  if (!user?.passwordHash || !current || current.length > PASSWORD_MAX_LENGTH || !(await verifyPassword(current, user.passwordHash, pepper)).ok) {
    throw apiError(422, 'invalid_input', { fields: { currentPassword: 'wrong_password' } })
  }
  const problem = passwordProblem(next, { email: auth.user.email, name: auth.user.name })
  if (problem) throw apiError(422, 'invalid_input', { fields: { newPassword: problem } })
  if (next === current) throw apiError(422, 'invalid_input', { fields: { newPassword: 'same_as_old' } })

  await db.update(users).set({ passwordHash: await hashPassword(next, pepper) }).where(eq(users.id, auth.user.id))
  const revoked = await revokeOtherSessions(event, auth.user.id, auth.sessionId)
  return { ok: true, revoked }
})
