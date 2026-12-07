// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { emailTokens, users } from '../../db/schema'
import { resetPasswordEmail } from '../../email/templates'

// Sends a password reset link, only when an email provider is configured. The response is always the same, so
// nobody can probe which accounts exist. Send failures only go to the server log, for the same reason.
const RESET_TTL_MINUTES = 60

export default defineEventHandler(async (event) => {
  if (!emailConfig(event)) throw apiError(409, 'email_not_configured')
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const email = normalizeEmail(body.email)
  if (!email) throw apiError(422, 'invalid_input', { fields: { email: 'invalid_email' } })

  const ip = clientIp(event) ?? 'unknown'
  const byIp = await consumeRateLimit(db, `forgot:ip:${ip}`, LIMITS.forgotIp.limit, LIMITS.forgotIp.window)
  if (!byIp.ok) {
    setResponseHeader(event, 'Retry-After', byIp.retryAfter)
    throw apiError(429, 'rate_limited', { retryAfter: byIp.retryAfter })
  }
  if (!await verifyTurnstile(event, body.turnstileToken)) throw apiError(400, 'turnstile_failed')
  // The per-email limit isn't reported, since that would reveal which emails are registered.
  const byEmail = await consumeRateLimit(db, `forgot:email:${email}`, LIMITS.forgotEmail.limit, LIMITS.forgotEmail.window)
  if (!byEmail.ok) return { ok: true }

  const [user] = await db.select({ id: users.id, name: users.name, locale: users.locale, suspendedAt: users.suspendedAt })
    .from(users).where(eq(users.email, email)).limit(1)
  if (!user || user.suspendedAt) return { ok: true }

  // A reset link built from the Host header could point at an attacker's domain, so Docker needs POSMED_PUBLIC_URL.
  const origin = trustedOrigin(event)
  if (!origin) {
    console.warn('[posmed] reset password email not sent: set POSMED_PUBLIC_URL so the link can\'t be forged')
    return { ok: true }
  }

  const now = Date.now()
  const token = randomToken(32)
  // Any older unused link stops working.
  await db.delete(emailTokens).where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'reset_password'), isNull(emailTokens.usedAt)))
  await db.insert(emailTokens).values({ id: ulid(now), userId: user.id, purpose: 'reset_password', tokenHash: await sha256Hex(token), expiresAt: now + RESET_TTL_MINUTES * 60_000, createdAt: now })
  // Sent after the response, so a registered email doesn't answer noticeably slower than an unknown one.
  const sending = sendEmail(event, resetPasswordEmail(user.locale ?? 'id', email, { name: user.name, link: `${origin}/reset-password/${token}`, minutes: RESET_TTL_MINUTES }))
    .catch((err) => {
      console.error('[posmed] email reset password gagal dikirim', err instanceof Error ? err.message : err)
    })
  event.waitUntil(sending)
  return { ok: true }
})
