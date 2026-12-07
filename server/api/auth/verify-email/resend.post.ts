// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../../db/schema'

// Sends a new verification link to the signed-in user, from the banner in the app.
export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event)
  if (!emailVerificationEnabled(event)) throw apiError(409, 'email_not_configured')
  const db = getDb(event)
  const [row] = await db.select({ verifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, user.id)).limit(1)
  if (row?.verifiedAt) throw apiError(409, 'verify_not_needed')
  const limited = await consumeRateLimit(db, `verify:resend:${user.id}`, LIMITS.verifyResend.limit, LIMITS.verifyResend.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })
  try {
    if (!await sendVerificationEmail(event, user)) throw apiError(409, 'email_not_configured')
  }
  catch (err) {
    if ((err as { statusCode?: number }).statusCode) throw err
    console.error('[posmed] email verifikasi gagal dikirim', err instanceof Error ? err.message : err)
    throw apiError(502, 'email_send_failed')
  }
  return { ok: true }
})
