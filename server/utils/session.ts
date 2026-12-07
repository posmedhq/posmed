// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import { sessions, users } from '../db/schema'
import { imageUrl } from './images'

// Sessions live in the `sessions` table. The cookie only holds a random 32-byte token, the table stores its SHA-256.
export const SESSION_COOKIE = 'posmed_session'
const DAY = 24 * 60 * 60 * 1000
// "Ingat perangkat ini" gives 30 days, extended while in use. Without it, the session ends after 1 day
// and the cookie is dropped when the browser closes.
export const SESSION_TTL = { remember: 30 * DAY, short: DAY }
// last_seen_at is updated at most once per 5 minutes, so we don't write to the database on every request.
const TOUCH_EVERY = 5 * 60 * 1000

export interface AuthUser {
  id: string
  email: string
  name: string
  plan: string
  locale: 'id' | 'en' | null
  avatarUrl: string | null
  emailVerified: boolean
  impersonated?: boolean
}

export interface AuthContext {
  user: AuthUser
  sessionId: string
}

// API errors look like { data: { code } }. The text is translated in the app, not on the server.
export function apiError(statusCode: number, code: string, extra: Record<string, unknown> = {}) {
  return createError({ statusCode, message: code, data: { code, ...extra } })
}

// User IP. On Workers from CF-Connecting-IP. On Docker from the socket, or from X-Forwarded-For when
// POSMED_TRUST_PROXY=1 because Posmed sits behind a reverse proxy. Proxies append the address they saw to that
// header, so the last entry is the one our proxy wrote. Earlier entries come from the client and can be anything.
export function clientIp(event: H3Event): string | undefined {
  if (isWorkers()) return getRequestHeader(event, 'cf-connecting-ip') ?? undefined
  if (readEnv(event, 'POSMED_TRUST_PROXY') === '1') {
    const forwarded = getRequestHeader(event, 'x-forwarded-for')?.split(',').map(s => s.trim()).filter(Boolean)
    if (forwarded?.length) return forwarded[forwarded.length - 1]
  }
  return getRequestIP(event) ?? undefined
}

const secureCookie = () => !import.meta.dev

// An admin signing in as a user (from the cloud console) gets a short session that's never extended.
export const IMPERSONATE_TTL = 60 * 60 * 1000

export async function createSession(event: H3Event, userId: string, remember: boolean, kind: 'user' | 'impersonate' = 'user'): Promise<void> {
  const token = randomToken(32)
  const now = Date.now()
  const ttl = kind === 'impersonate' ? IMPERSONATE_TTL : remember ? SESSION_TTL.remember : SESSION_TTL.short
  await getDb(event).insert(sessions).values({
    idHash: await sha256Hex(token),
    userId,
    kind,
    userAgent: getRequestHeader(event, 'user-agent')?.slice(0, 400) ?? null,
    ip: clientIp(event) ?? null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ttl,
  })
  setCookie(event, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secureCookie(),
    sameSite: 'lax',
    path: '/',
    maxAge: remember ? ttl / 1000 : undefined,
  })
}

export function clearSessionCookie(event: H3Event): void {
  deleteCookie(event, SESSION_COOKIE, { httpOnly: true, secure: secureCookie(), sameSite: 'lax', path: '/' })
}

// This request's session, checked once and then cached in event.context.
export async function getAuth(event: H3Event): Promise<AuthContext | null> {
  const ctx = event.context as { auth?: AuthContext | null }
  if (ctx.auth !== undefined) return ctx.auth
  ctx.auth = await resolveAuth(event)
  return ctx.auth
}

async function resolveAuth(event: H3Event): Promise<AuthContext | null> {
  const token = getCookie(event, SESSION_COOKIE)
  if (!token || token.length > 100) return null
  const idHash = await sha256Hex(token)
  const now = Date.now()
  const db = getDb(event)
  const [row] = await db
    .select({
      idHash: sessions.idHash,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      kind: sessions.kind,
      user: { id: users.id, email: users.email, name: users.name, plan: users.plan, locale: users.locale, avatarImageId: users.avatarImageId, suspendedAt: users.suspendedAt, emailVerifiedAt: users.emailVerifiedAt },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.idHash, idHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
    .limit(1)
  if (!row || row.user.suspendedAt) {
    clearSessionCookie(event)
    return null
  }
  if (now - row.lastSeenAt > TOUCH_EVERY) {
    // 30-day sessions are extended while in use. Short sessions aren't.
    const remembered = row.kind === 'user' && row.expiresAt - row.createdAt > SESSION_TTL.short
    await db.update(sessions)
      .set({ lastSeenAt: now, ...(remembered ? { expiresAt: now + SESSION_TTL.remember } : {}) })
      .where(eq(sessions.idHash, idHash))
  }
  const { suspendedAt: _s, avatarImageId, emailVerifiedAt, ...rest } = row.user
  const user = { ...rest, avatarUrl: imageUrl(avatarImageId), emailVerified: emailVerifiedAt != null, ...(row.kind === 'impersonate' ? { impersonated: true } : {}) }
  return { user, sessionId: row.idHash }
}

export async function requireAuth(event: H3Event): Promise<AuthContext> {
  const auth = await getAuth(event)
  if (!auth) throw apiError(401, 'unauthenticated')
  return auth
}

// For account security changes (password, 2FA, profile and email, other sessions). An admin signed in as the user
// to help can look around and fix posts, but never take over the account.
export async function requireOwnSession(event: H3Event): Promise<AuthContext> {
  const auth = await requireAuth(event)
  if (auth.user.impersonated) throw apiError(403, 'impersonation_blocked')
  return auth
}

export async function revokeSession(event: H3Event, userId: string, sessionId: string): Promise<boolean> {
  const result = await getDb(event).update(sessions)
    .set({ revokedAt: Date.now() })
    .where(and(eq(sessions.idHash, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)))
  return (changes(result) ?? 0) > 0
}

export async function revokeOtherSessions(event: H3Event, userId: string, keepSessionId: string): Promise<number> {
  const result = await getDb(event).update(sessions)
    .set({ revokedAt: Date.now() })
    .where(and(eq(sessions.userId, userId), ne(sessions.idHash, keepSessionId), isNull(sessions.revokedAt)))
  return changes(result) ?? 0
}
