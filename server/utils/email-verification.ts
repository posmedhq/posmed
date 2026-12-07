// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { emailTokens, users } from '../db/schema'
import { verifyEmail } from '../email/templates'
import { releaseHeldTargets } from '../publishing/email-hold'

// Email verification only matters when Posmed can send email. Without a provider (a CE install without email) there
// is no way to verify, so nothing is held and the banner stays hidden.
const VERIFY_TTL_HOURS = 48

export function emailVerificationEnabled(event: H3Event): boolean {
  return !!emailConfig(event)
}

// Creates a fresh link (older unused ones stop working) and sends it. Returns false when nothing could be sent, for
// example without POSMED_PUBLIC_URL on Docker, where a link built from the Host header could be forged.
export async function sendVerificationEmail(event: H3Event, user: { id: string, email: string, name: string, locale: 'id' | 'en' | null }): Promise<boolean> {
  if (!emailVerificationEnabled(event)) return false
  const origin = trustedOrigin(event)
  if (!origin) {
    console.warn('[posmed] verification email not sent: set POSMED_PUBLIC_URL so the link can\'t be forged')
    return false
  }
  const db = getDb(event)
  const now = Date.now()
  const token = randomToken(32)
  await db.delete(emailTokens).where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'verify_email'), isNull(emailTokens.usedAt)))
  await db.insert(emailTokens).values({ id: ulid(now), userId: user.id, purpose: 'verify_email', tokenHash: await sha256Hex(token), expiresAt: now + VERIFY_TTL_HOURS * 3_600_000, createdAt: now })
  await sendEmail(event, verifyEmail(user.locale ?? 'id', user.email, { name: user.name, link: `${origin}/verify-email/${token}`, hours: VERIFY_TTL_HOURS }))
  return true
}

// Uses a link: marks the email verified and puts held posts back on the schedule. Null when the link isn't valid.
export async function redeemVerificationToken(event: H3Event, token: string): Promise<{ userId: string, released: number } | null> {
  const db = getDb(event)
  const now = Date.now()
  const [row] = await db.select({ id: emailTokens.id, userId: emailTokens.userId }).from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, await sha256Hex(token)), eq(emailTokens.purpose, 'verify_email'), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
    .limit(1)
  if (!row) return null
  // Marking the token used is the lock: only one request gets to flip it.
  const used = await db.update(emailTokens).set({ usedAt: now }).where(and(eq(emailTokens.id, row.id), isNull(emailTokens.usedAt))).returning({ id: emailTokens.id })
  if (!used.length) return null
  await db.update(users).set({ emailVerifiedAt: now }).where(and(eq(users.id, row.userId), isNull(users.emailVerifiedAt)))
  const released = await releaseHeldTargets(db, row.userId, now)
  return { userId: row.userId, released }
}
