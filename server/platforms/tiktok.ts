// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// TikTok app (Login Kit and Content Posting API). OAuth v2 with PKCE, 24-hour access tokens refreshed
// with a 365-day refresh token (tested Nov 2026).
import type { CredentialTestResult } from './types'

export const TIKTOK_AUTH = 'https://www.tiktok.com/v2/auth/authorize/'
export const TIKTOK_API = 'https://open.tiktokapis.com'

export type FetchLike = (url: string, init: RequestInit & { duplex?: 'half' }) => Promise<Response>
const defaultFetch: FetchLike = (url, init) => fetch(url, init as RequestInit)

// TikTok app mode. direct: the video goes live right away (needs video.publish, public only after the audit).
// inbox: the video lands in the TikTok inbox and the account owner taps Post on their phone.
export const TIKTOK_MODES = ['direct', 'inbox'] as const
export type TiktokMode = (typeof TIKTOK_MODES)[number]

// Direct Post only calls /post/publish/video/init/, which needs video.publish. video.upload is for the inbox endpoint,
// so it's left out of direct mode: TikTok's app review asks for no scope the app doesn't use.
export function tiktokScopes(mode: TiktokMode): string {
  return mode === 'direct' ? 'user.info.basic,video.publish' : 'user.info.basic,video.upload'
}

// TikTok rejects with string codes. reauth means the token or its permissions are no longer valid.
export class TiktokError extends Error {
  constructor(message: string, public code: string, public status: number) {
    super(message)
  }

  get reauth(): boolean {
    return ['access_token_invalid', 'scope_not_authorized', 'invalid_grant', 'invalid_client'].includes(this.code)
  }
}

export interface TiktokTokens {
  accessToken: string
  refreshToken: string
  openId: string
  scope: string
  expiresAt: number
  refreshExpiresAt: number
}

export function tiktokAuthUrl(opts: { clientKey: string, redirectUri: string, state: string, codeChallenge: string, mode: TiktokMode }): string {
  const url = new URL(TIKTOK_AUTH)
  url.search = new URLSearchParams({
    client_key: opts.clientKey,
    scope: tiktokScopes(opts.mode),
    response_type: 'code',
    redirect_uri: opts.redirectUri,
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: 'S256',
    // Always show TikTok's consent screen, even for an account that already allowed Posmed. Connecting is rare, and
    // the user should see what they grant every time (the app review demo needs it too).
    disable_auto_auth: '1',
  }).toString()
  return url.toString()
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  open_id?: string
  scope?: string
  expires_in?: number
  refresh_expires_in?: number
  error?: string
  error_description?: string
}

async function postToken(params: Record<string, string>, doFetch: FetchLike, now: number): Promise<TiktokTokens> {
  const res = await doFetch(`${TIKTOK_API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  const data = await res.json().catch(() => ({})) as TokenResponse
  if (!res.ok || data.error || !data.access_token) {
    throw new TiktokError(`Token TikTok ditolak: ${data.error_description ?? data.error ?? `HTTP ${res.status}`}`.slice(0, 300), data.error ?? 'token_failed', res.status)
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? '',
    openId: data.open_id ?? '',
    scope: data.scope ?? '',
    expiresAt: now + (data.expires_in ?? 86_400) * 1000,
    refreshExpiresAt: now + (data.refresh_expires_in ?? 31_536_000) * 1000,
  }
}

export function exchangeTiktokCode(opts: { clientKey: string, clientSecret: string, redirectUri: string, code: string, codeVerifier: string }, doFetch = defaultFetch, now = Date.now()) {
  return postToken({
    client_key: opts.clientKey,
    client_secret: opts.clientSecret,
    code: opts.code,
    grant_type: 'authorization_code',
    redirect_uri: opts.redirectUri,
    code_verifier: opts.codeVerifier,
  }, doFetch, now)
}

export function refreshTiktokToken(opts: { clientKey: string, clientSecret: string, refreshToken: string }, doFetch = defaultFetch, now = Date.now()) {
  return postToken({ client_key: opts.clientKey, client_secret: opts.clientSecret, grant_type: 'refresh_token', refresh_token: opts.refreshToken }, doFetch, now)
}

// Content Posting and User Info calls. Successful responses still carry error.code "ok".
export async function tiktokApi<T>(path: string, token: string, opts: { method?: 'GET' | 'POST', body?: unknown, fetch?: FetchLike } = {}): Promise<T> {
  const method = opts.method ?? 'POST'
  const res = await (opts.fetch ?? defaultFetch)(`${TIKTOK_API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'content-type': 'application/json; charset=UTF-8' } : {}) },
    ...(method === 'POST' ? { body: JSON.stringify(opts.body ?? {}) } : {}),
  })
  const out = parseJson(await res.text().catch(() => '')) as { data?: T, error?: { code?: string, message?: string, log_id?: string } }
  const code = out.error?.code
  if (!res.ok || (code && code !== 'ok')) {
    throw new TiktokError(`${out.error?.message || `HTTP ${res.status}`}${out.error?.log_id ? ` (log_id ${out.error.log_id})` : ''}`.slice(0, 300), code ?? `http_${res.status}`, res.status)
  }
  return out.data as T
}

// TikTok post IDs are int64 (around 7.3e18), past JavaScript's safe integer range, so they're read as strings
// before JSON.parse to avoid rounding.
export function parseJson(text: string): unknown {
  const safe = text.replace(/("publicaly_available_post_id"\s*:\s*\[)([^\]]*)\]/g, (_, head: string, list: string) => `${head}${list.replace(/-?\d+/g, '"$&"')}]`)
  try {
    return JSON.parse(safe)
  }
  catch {
    return {}
  }
}

export interface TiktokProfile { openId: string, displayName: string, avatarUrl: string | null }

export async function fetchTiktokProfile(token: string, doFetch = defaultFetch): Promise<TiktokProfile> {
  const data = await tiktokApi<{ user?: { open_id?: string, display_name?: string, avatar_url?: string } }>('/v2/user/info/?fields=open_id,display_name,avatar_url', token, { method: 'GET', fetch: doFetch })
  return { openId: data.user?.open_id ?? '', displayName: data.user?.display_name ?? 'TikTok', avatarUrl: data.user?.avatar_url ?? null }
}

export const TIKTOK_PRIVACY = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] as const
export type TiktokPrivacy = (typeof TIKTOK_PRIVACY)[number]

// Account info that must be checked before a Direct Post: privacy options, interactions disabled on the account,
// and max duration. Needs the video.publish scope.
export interface CreatorInfo {
  username: string | null
  nickname: string | null
  avatarUrl: string | null
  privacyOptions: TiktokPrivacy[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxDurationSec: number | null
}

interface CreatorInfoResponse {
  creator_username?: string
  creator_nickname?: string
  creator_avatar_url?: string
  privacy_level_options?: string[]
  comment_disabled?: boolean
  duet_disabled?: boolean
  stitch_disabled?: boolean
  max_video_post_duration_sec?: number
}

export async function queryCreatorInfo(token: string, doFetch = defaultFetch): Promise<CreatorInfo> {
  const d = await tiktokApi<CreatorInfoResponse>('/v2/post/publish/creator_info/query/', token, { fetch: doFetch })
  return {
    username: d.creator_username ?? null,
    nickname: d.creator_nickname ?? null,
    avatarUrl: d.creator_avatar_url ?? null,
    privacyOptions: (d.privacy_level_options ?? []).filter((p): p is TiktokPrivacy => (TIKTOK_PRIVACY as readonly string[]).includes(p)),
    commentDisabled: !!d.comment_disabled,
    duetDisabled: !!d.duet_disabled,
    stitchDisabled: !!d.stitch_disabled,
    maxDurationSec: d.max_video_post_duration_sec ?? null,
  }
}

// A client credentials token is only issued when the client key and client secret match.
export async function testTiktokCredentials(clientKey: string, clientSecret: string): Promise<CredentialTestResult> {
  try {
    const res = await fetch(`${TIKTOK_API}/v2/oauth/token/`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: clientKey, client_secret: clientSecret, grant_type: 'client_credentials' }),
    })
    const data = await res.json().catch(() => ({})) as { access_token?: string, error?: string, error_description?: string }
    if (data.access_token) return { ok: true }
    if (data.error === 'invalid_client' || data.error === 'invalid_request') return { ok: false, reason: 'invalid_client', detail: data.error_description ?? data.error }
    return { ok: false, reason: 'unexpected', detail: data.error_description ?? data.error ?? `HTTP ${res.status}` }
  }
  catch (err) {
    return { ok: false, reason: 'unreachable', detail: err instanceof Error ? err.message : 'fetch failed' }
  }
}
