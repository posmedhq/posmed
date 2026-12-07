// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Uses a verification link. Posted by the /verify-email/[token] page rather than done on GET, so mail scanners that
// open links don't use them up. Works without being signed in, the link itself is the proof.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const ip = clientIp(event) ?? 'unknown'
  const limited = await consumeRateLimit(db, `verify:ip:${ip}`, LIMITS.verifyIp.limit, LIMITS.verifyIp.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const result = token ? await redeemVerificationToken(event, token) : null
  if (!result) throw apiError(400, 'verify_link_invalid')
  return { ok: true, released: result.released }
})
