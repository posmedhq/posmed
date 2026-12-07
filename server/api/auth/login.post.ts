// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../db/schema'

// Sign in with email and password. The failure message is always the same, so nobody can probe which accounts exist.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  if (!email || !password || password.length > PASSWORD_MAX_LENGTH) throw apiError(401, 'invalid_credentials')

  const ip = clientIp(event) ?? 'unknown'
  const byIp = await consumeRateLimit(db, `login:ip:${ip}`, LIMITS.loginIp.limit, LIMITS.loginIp.window)
  const byEmail = await consumeRateLimit(db, `login:email:${email}`, LIMITS.loginEmail.limit, LIMITS.loginEmail.window)
  if (!byIp.ok || !byEmail.ok) {
    const retryAfter = Math.max(byIp.ok ? 0 : byIp.retryAfter, byEmail.ok ? 0 : byEmail.retryAfter)
    setResponseHeader(event, 'Retry-After', retryAfter)
    throw apiError(429, 'rate_limited', { retryAfter })
  }
  if (!await verifyTurnstile(event, body.turnstileToken)) throw apiError(400, 'turnstile_failed')

  const pepper = passwordPepper(event)
  const [user] = await db.select({ id: users.id, passwordHash: users.passwordHash, suspendedAt: users.suspendedAt })
    .from(users).where(eq(users.email, email)).limit(1)
  if (!user?.passwordHash) {
    await burnPasswordTime(password, pepper)
    throw apiError(401, 'invalid_credentials')
  }
  const result = await verifyPassword(password, user.passwordHash, pepper)
  if (!result.ok) throw apiError(401, 'invalid_credentials')
  if (user.suspendedAt) throw apiError(403, 'account_suspended')

  const now = Date.now()
  if (result.needsRehash) await db.update(users).set({ passwordHash: await hashPassword(password, pepper) }).where(eq(users.id, user.id))

  // With 2FA on, no session is created yet. The user is asked for a code via /api/auth/2fa with a temporary ticket.
  const mfa = await loadMfa(db, user.id)
  if (mfa?.enabledAt) {
    setMfaCookie(event, await createMfaTicket(user.id, body.remember === true, encryptionKey(event)))
    return { ok: true, mfaRequired: true }
  }

  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id))
  await clearRateLimit(db, `login:email:${email}`)
  await createSession(event, user.id, body.remember === true)
  return { ok: true, mfaRequired: false }
})
