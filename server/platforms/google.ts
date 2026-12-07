// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Google OAuth for YouTube. The youtube scope (not just youtube.upload) because setting a cover through
// thumbnails.set needs it. access_type=offline and prompt=consent so a refresh token is always returned.
import type { CredentialTestResult } from './types'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
// The narrowest pair that does the job: youtube.upload for videos.insert and thumbnails.set, youtube.readonly for
// channels.list (which channel got connected) and videos.list (waiting for processing before setting the cover).
// Accounts connected earlier with the full youtube scope keep working, it covers both.
export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']

export interface GoogleTokens {
  accessToken: string
  refreshToken: string | null
  expiresAt: number
  scope: string
  // Refresh token lifetime if Google limits it (refresh_token_expires_in), null when not given.
  refreshExpiresAt: number | null
}

// Exchanges a fake code: invalid_grant means Google recognized the client ID and secret, invalid_client means
// they're wrong.
export async function testGoogleCredentials(clientId: string, clientSecret: string, redirectUri: string): Promise<CredentialTestResult> {
  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code: 'posmed-tes-koneksi', grant_type: 'authorization_code', redirect_uri: redirectUri }),
    })
    const data = await res.json().catch(() => ({})) as { error?: string, error_description?: string }
    if (data.error === 'invalid_grant') return { ok: true }
    if (data.error === 'invalid_client' || data.error === 'unauthorized_client') return { ok: false, reason: 'invalid_client', detail: data.error_description ?? data.error }
    return { ok: false, reason: 'unexpected', detail: data.error_description ?? data.error ?? `HTTP ${res.status}` }
  }
  catch (err) {
    return { ok: false, reason: 'unreachable', detail: err instanceof Error ? err.message : 'fetch failed' }
  }
}

export function googleAuthUrl(opts: { clientId: string, redirectUri: string, state: string, codeChallenge: string }): string {
  const url = new URL(AUTH_URL)
  url.search = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: 'S256',
  }).toString()
  return url.toString()
}

async function tokenRequest(params: Record<string, string>): Promise<GoogleTokens> {
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(params) })
  const data = await res.json().catch(() => ({})) as { access_token?: string, refresh_token?: string, expires_in?: number, refresh_token_expires_in?: number, scope?: string, error?: string, error_description?: string }
  if (!res.ok || !data.access_token) throw new GoogleError(data.error ?? `http_${res.status}`, data.error_description ?? 'Token Google gagal didapat.')
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? '',
    refreshExpiresAt: data.refresh_token_expires_in ? Date.now() + data.refresh_token_expires_in * 1000 : null,
  }
}

export class GoogleError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

export function exchangeGoogleCode(opts: { clientId: string, clientSecret: string, redirectUri: string, code: string, codeVerifier: string }): Promise<GoogleTokens> {
  return tokenRequest({ client_id: opts.clientId, client_secret: opts.clientSecret, redirect_uri: opts.redirectUri, code: opts.code, code_verifier: opts.codeVerifier, grant_type: 'authorization_code' })
}

// invalid_grant here means the refresh token was revoked or expired (for example 7 days while the app is still in
// Testing).
export function refreshGoogleToken(opts: { clientId: string, clientSecret: string, refreshToken: string }): Promise<GoogleTokens> {
  return tokenRequest({ client_id: opts.clientId, client_secret: opts.clientSecret, refresh_token: opts.refreshToken, grant_type: 'refresh_token' })
}

export async function revokeGoogleToken(token: string): Promise<void> {
  if (!token) return
  await fetch(REVOKE_URL, { method: 'POST', body: new URLSearchParams({ token }) }).catch(() => {})
}

export interface YouTubeChannel {
  id: string
  title: string
  handle: string | null
  avatarUrl: string | null
}

// Channels owned by the account that just signed in. A Google account without a channel can still sign in, the list
// is empty.
export async function fetchYouTubeChannels(accessToken: string): Promise<YouTubeChannel[]> {
  const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${accessToken}` } })
  if (!res.ok) throw new GoogleError(`http_${res.status}`, `Daftar channel YouTube gagal dibaca (HTTP ${res.status}).`)
  const data = await res.json() as { items?: { id: string, snippet: { title: string, customUrl?: string, thumbnails?: { default?: { url: string } } } }[] }
  return (data.items ?? []).map(i => ({
    id: i.id,
    title: i.snippet.title,
    handle: i.snippet.customUrl ?? null,
    avatarUrl: i.snippet.thumbnails?.default?.url ?? null,
  }))
}

export interface VideoStats { views: number, likes: number, comments: number }

// Public counters of up to 50 videos in one call (videos.list part=statistics, 1 quota unit). Needs youtube.readonly.
// Videos that are gone or private to someone else are simply missing from the result. Likes can be hidden by the
// owner, then they count as 0.
export async function fetchYouTubeStats(accessToken: string, ids: string[], fetchImpl: typeof fetch = fetch): Promise<Map<string, VideoStats>> {
  const out = new Map<string, VideoStats>()
  if (!ids.length) return out
  const res = await fetchImpl(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids.slice(0, 50).map(encodeURIComponent).join(',')}`, { headers: { authorization: `Bearer ${accessToken}` } })
  if (!res.ok) throw new GoogleError(`http_${res.status}`, `Statistik video YouTube gagal dibaca (HTTP ${res.status}).`)
  const data = await res.json() as { items?: { id: string, statistics?: { viewCount?: string, likeCount?: string, commentCount?: string } }[] }
  for (const item of data.items ?? []) {
    const s = item.statistics ?? {}
    out.set(item.id, { views: Number(s.viewCount ?? 0), likes: Number(s.likeCount ?? 0), comments: Number(s.commentCount ?? 0) })
  }
  return out
}
