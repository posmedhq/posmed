// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq, sql } from 'drizzle-orm'
import { rateLimits } from '../db/schema'
import type { H3Event } from 'h3'
import type { Db } from '../db/types'
import { readEnv } from './env'

export interface RateLimitResult {
  ok: boolean
  // Seconds until the next window, for the Retry-After header.
  retryAfter: number
  // Requests counted in the current window, including this one.
  count: number
}

// Increments one key's count in a single atomic query, safe to call concurrently on D1 and libSQL.
export async function consumeRateLimit(db: Db, key: string, limit: number, windowSeconds: number, now = Date.now()): Promise<RateLimitResult> {
  const resetAt = now + windowSeconds * 1000
  const [row] = await db.insert(rateLimits)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN ${resetAt} ELSE ${rateLimits.resetAt} END`,
      },
    })
    .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt })
  const count = row?.count ?? 1
  const retryAfter = Math.max(1, Math.ceil(((row?.resetAt ?? resetAt) - now) / 1000))
  return { ok: count <= limit, retryAfter, count }
}

export async function clearRateLimit(db: Db, key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key))
}

// Default limits. Login is counted per IP and per email, so guesses from many IPs at one account still get held back.
export const LIMITS = {
  loginIp: { limit: 30, window: 15 * 60 },
  loginEmail: { limit: 10, window: 15 * 60 },
  setupIp: { limit: 10, window: 15 * 60 },
  forgotIp: { limit: 10, window: 15 * 60 },
  forgotEmail: { limit: 3, window: 60 * 60 },
  resetIp: { limit: 20, window: 15 * 60 },
  verifyIp: { limit: 20, window: 15 * 60 },
  verifyResend: { limit: 3, window: 60 * 60 },
} as const

// Request limits for the public API and MCP. Per key, so one runaway script or a leaked key can't flood the server,
// with a tighter limit on uploads and ingest, which are the heavy calls. Wrong keys are counted per IP. CE owners can
// change the two per-key numbers with POSMED_API_RATE_PER_MINUTE and POSMED_API_UPLOAD_RATE_PER_MINUTE.
export const API_BAD_KEY = { limit: 20, window: 10 * 60 }

export function apiRateLimits(event: H3Event) {
  const num = (name: string, fallback: number) => {
    const n = Number(readEnv(event, name))
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
  }
  return {
    perMinute: num('POSMED_API_RATE_PER_MINUTE', 120),
    uploadsPerMinute: num('POSMED_API_UPLOAD_RATE_PER_MINUTE', 30),
  }
}
