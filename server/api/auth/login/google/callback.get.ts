// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { userIdentities, users } from '../../../../db/schema'
import { releaseHeldTargets } from '../../../../publishing/email-hold'

// Google sends the browser back here. The code is swapped for an ID token straight from Google over HTTPS, so its
// claims can be read without checking the signature (OpenID Connect allows this for tokens from the token endpoint).
// The Google account is matched by its subject id, then by email: an existing account with that email is joined to
// it automatically, since Google already proved the email. A new email signs up when the edition allows it.
// Problems land on /login with ?sso_error=<code> so the page can say what went wrong.
export default defineEventHandler(async (event) => {
  const fail = (code: string) => sendRedirect(event, `/login?sso_error=${code}`, 302)
  const raw = getCookie(event, SSO_COOKIE)
  deleteCookie(event, SSO_COOKIE, { path: '/api/auth/login/google' })
  const saved = (() => {
    try {
      return raw ? JSON.parse(raw) as { state: string, verifier: string, next: string } : null
    }
    catch {
      return null
    }
  })()
  const q = getQuery(event)
  if (q.error) return fail('sso_cancelled')
  if (!saved || !q.code || q.state !== saved.state) return fail('sso_failed')
  const app = await googleLoginApp(event)
  if (!app) return fail('sso_failed')

  const db = getDb(event)
  const ip = clientIp(event) ?? 'unknown'
  const limited = await consumeRateLimit(db, `sso:ip:${ip}`, LIMITS.loginIp.limit, LIMITS.loginIp.window)
  if (!limited.ok) return fail('rate_limited')

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: String(q.code), client_id: app.clientId, client_secret: app.clientSecret, redirect_uri: googleLoginRedirectUri(event), grant_type: 'authorization_code', code_verifier: saved.verifier }),
  }).catch(() => null)
  const tokens = res?.ok ? await res.json().catch(() => null) as { id_token?: string } | null : null
  const claims = (() => {
    try {
      const part = tokens?.id_token?.split('.')[1]
      return part ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))) as Record<string, unknown> : null
    }
    catch {
      return null
    }
  })()
  if (!claims || claims.aud !== app.clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(String(claims.iss)) || Number(claims.exp) * 1000 < Date.now()) return fail('sso_failed')
  const sub = String(claims.sub ?? '')
  const email = normalizeEmail(claims.email)
  if (!sub || !email) return fail('sso_failed')
  if (claims.email_verified !== true) return fail('sso_email_unverified')

  const now = Date.now()
  let userId: string | null
  const [linked] = await db.select({ userId: userIdentities.userId }).from(userIdentities).where(and(eq(userIdentities.provider, 'google'), eq(userIdentities.providerUserId, sub))).limit(1)
  if (linked) userId = linked.userId
  else {
    const [byEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
    if (byEmail) userId = byEmail.id
    else {
      const signup = ssoSignupHandler()
      if (!signup) return fail('sso_no_account')
      const name = cleanText(claims.name, 100) ?? email.split('@')[0]!
      const locale = String(claims.locale ?? '').startsWith('en') ? 'en' : String(claims.locale ?? '').startsWith('id') ? 'id' : null
      userId = await signup(event, { email, name, locale })
      if (!userId) return fail('signup_closed')
    }
    await db.insert(userIdentities).values({ id: ulid(now), userId, provider: 'google', providerUserId: sub, email, createdAt: now }).onConflictDoNothing()
  }

  const [user] = await db.select({ suspendedAt: users.suspendedAt, verifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, userId)).limit(1)
  if (!user) return fail('sso_failed')
  if (user.suspendedAt) return fail('account_suspended')
  // Google already proved the email, held posts can go out.
  if (!user.verifiedAt) {
    await db.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, userId))
    await releaseHeldTargets(db, userId, now)
  }
  // 2FA still applies: the code step on /login takes over from here.
  const mfa = await loadMfa(db, userId)
  if (mfa?.enabledAt) {
    setMfaCookie(event, await createMfaTicket(userId, true, encryptionKey(event)))
    return sendRedirect(event, `/login?mfa=1&next=${encodeURIComponent(saved.next)}`, 302)
  }
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId))
  await createSession(event, userId, true)
  return sendRedirect(event, saved.next || '/', 302)
})
