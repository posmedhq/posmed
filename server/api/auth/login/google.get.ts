// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Starts "Masuk dengan Google": a random state and a PKCE verifier go into a 10-minute cookie, then the browser goes
// to Google's consent screen. ?next= is where to land after signing in, kept to paths on this site.
export default defineEventHandler(async (event) => {
  const app = await googleLoginApp(event)
  if (!app) throw apiError(404, 'not_found')
  const state = randomToken(16)
  const verifier = randomToken(32)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const next = String(getQuery(event).next ?? '')
  setCookie(event, SSO_COOKIE, JSON.stringify({ state, verifier, next: next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/' }), {
    httpOnly: true,
    secure: !import.meta.dev,
    sameSite: 'lax',
    path: '/api/auth/login/google',
    maxAge: 600,
  })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: googleLoginRedirectUri(event),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()
  return sendRedirect(event, url.toString(), 302)
})
