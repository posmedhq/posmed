// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { userMfa, users } from '../../db/schema'

// Second login step: a 6-digit code from the authenticator app or one of the backup codes.
// The ticket from the password step lives in the posmed_mfa cookie and is valid for 5 minutes.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const key = encryptionKey(event)
  const ticket = await readMfaTicket(getCookie(event, MFA_COOKIE), key)
  if (!ticket) throw apiError(401, 'mfa_expired')

  const limited = await consumeRateLimit(db, `mfa:user:${ticket.userId}`, LIMITS.loginEmail.limit, LIMITS.loginEmail.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })

  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const code = String(body.code ?? '').trim()
  const row = await loadMfa(db, ticket.userId)
  if (!row?.enabledAt || !row.totpSecretEnc) throw apiError(401, 'mfa_expired')

  const secret = await decryptSecret(row.totpSecretEnc, key)
  const step = verifyTotp(secret, code, row.lastTotpStep)
  if (step !== null) {
    // Only store the step if it's still newer, so two concurrent requests can't both get through.
    const result = await db.update(userMfa).set({ lastTotpStep: step })
      .where(and(eq(userMfa.userId, ticket.userId), or(isNull(userMfa.lastTotpStep), lt(userMfa.lastTotpStep, step))))
    if (!changes(result)) throw apiError(422, 'invalid_input', { fields: { code: 'wrong_code' } })
  }
  else {
    const hashes = JSON.parse(row.backupCodesJson ?? '[]') as string[]
    const rest = await consumeBackupCode(hashes, code)
    if (!rest) throw apiError(422, 'invalid_input', { fields: { code: 'wrong_code' } })
    const result = await db.update(userMfa).set({ backupCodesJson: JSON.stringify(rest) })
      .where(and(eq(userMfa.userId, ticket.userId), eq(userMfa.backupCodesJson, row.backupCodesJson!)))
    if (!changes(result)) throw apiError(422, 'invalid_input', { fields: { code: 'wrong_code' } })
  }

  const [user] = await db.select({ email: users.email, suspendedAt: users.suspendedAt }).from(users).where(eq(users.id, ticket.userId)).limit(1)
  if (!user || user.suspendedAt) throw apiError(403, 'account_suspended')
  await db.update(users).set({ lastLoginAt: Date.now() }).where(eq(users.id, ticket.userId))
  await clearRateLimit(db, `login:email:${user.email}`)
  await clearRateLimit(db, `mfa:user:${ticket.userId}`)
  clearMfaCookie(event)
  await createSession(event, ticket.userId, ticket.remember)
  return { ok: true }
})
