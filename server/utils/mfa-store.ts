// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { userMfa, users } from '../db/schema'
import type { Db } from '../db/types'

// The user's 2FA row. Empty enabledAt means it's only been set up (QR shown) but not confirmed yet.
export async function loadMfa(db: Db, userId: string) {
  const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, userId)).limit(1)
  return row ?? null
}

// Password is required to enable, disable, and regenerate backup codes.
export async function assertPassword(event: H3Event, userId: string, password: unknown): Promise<void> {
  const db = getDb(event)
  const limited = await consumeRateLimit(db, `password:user:${userId}`, LIMITS.loginEmail.limit, LIMITS.loginEmail.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })
  const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).limit(1)
  const ok = typeof password === 'string' && password.length <= PASSWORD_MAX_LENGTH && user?.passwordHash
    && (await verifyPassword(password, user.passwordHash, passwordPepper(event))).ok
  if (!ok) throw apiError(422, 'invalid_input', { fields: { password: 'wrong_password' } })
}
