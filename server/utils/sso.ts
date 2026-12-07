// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Sign in with Google. Its OAuth client is a different one from the YouTube upload client, in a Google Cloud project
// of its own, so the consent screen only asks for openid, email and profile and doesn't wait on YouTube's review.
// The client comes from a source an edition registers (the cloud keeps it in its console), then from env:
//   POSMED_LOGIN_GOOGLE_ID, POSMED_LOGIN_GOOGLE_SECRET
// Redirect URI to register at Google: {public URL}/api/auth/login/google/callback
export interface LoginApp { clientId: string, clientSecret: string }
export type LoginAppSource = (event: H3Event) => Promise<LoginApp | null>
let loginSource: LoginAppSource | null = null
export function registerLoginSource(source: LoginAppSource | null) {
  loginSource = source
}

export async function googleLoginApp(event: H3Event): Promise<LoginApp | null> {
  const sourced = loginSource ? await loginSource(event) : null
  if (sourced) return sourced
  const clientId = readEnv(event, 'POSMED_LOGIN_GOOGLE_ID')
  const clientSecret = readEnv(event, 'POSMED_LOGIN_GOOGLE_SECRET')
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

export const googleLoginRedirectUri = (event: H3Event) => `${publicOrigin(event)}/api/auth/login/google/callback`

// A Google account with no Posmed account yet. Core has no sign-up of its own (CE starts from /setup), so an edition
// that has sign-up registers this: it creates the account and its first team and returns the user id, or null when
// sign-up isn't open to that email.
export interface SsoProfile { email: string, name: string, locale: 'id' | 'en' | null }
export type SsoSignup = (event: H3Event, profile: SsoProfile) => Promise<string | null>
let ssoSignup: SsoSignup | null = null
export function registerSsoSignup(fn: SsoSignup | null) {
  ssoSignup = fn
}
export const ssoSignupHandler = () => ssoSignup

// Short-lived cookie that carries the state and PKCE verifier across the trip to Google and back.
export const SSO_COOKIE = 'posmed_sso'
