// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Meta app for Facebook Pages and Instagram. Threads has its own App ID, see threads.ts.
// Login goes through Facebook Login for Business ("login Terpadu"): the consent page uses config_id, not a scope list.
import type { CredentialTestResult } from './types'

// Version used and tested in testing (Nov 2026). v26.0 is the fallback if it breaks.
export const META_GRAPH_VERSION = 'v27.0'
const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`
// Login Terpadu consent page on business.facebook.com, the same one Meta's own dashboard opens. On this host
// the user gets Continue with Facebook or Continue with Instagram, so an Instagram account without a Page can
// get in (checked 8 Nov 2026 from the "Buat token akses" flow in the dashboard).
const DIALOG = `https://business.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export class MetaError extends Error {
  constructor(message: string, readonly code: number | null, readonly subcode: number | null = null, readonly status = 0) {
    super(message)
  }

  // 190 is an invalid token (expired, revoked, password changed), 10 and 200-299 are revoked permissions.
  get reauth() {
    return this.code === 190 || this.code === 10 || (this.code !== null && this.code >= 200 && this.code < 300)
  }
}

// An app token (client credentials) is only issued when the App ID and App Secret match.
export async function testMetaCredentials(appId: string, appSecret: string, fetchImpl: FetchLike = fetch): Promise<CredentialTestResult> {
  try {
    const url = new URL(`${GRAPH}/oauth/access_token`)
    url.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: 'client_credentials' }).toString()
    const res = await fetchImpl(url.toString())
    const data = await res.json().catch(() => ({})) as { access_token?: string, error?: { message?: string, code?: number } }
    if (data.access_token) return { ok: true }
    if (data.error?.code === 1 || data.error?.code === 101 || res.status === 400) return { ok: false, reason: 'invalid_client', detail: data.error?.message ?? `HTTP ${res.status}` }
    return { ok: false, reason: 'unexpected', detail: data.error?.message ?? `HTTP ${res.status}` }
  }
  catch (err) {
    return { ok: false, reason: 'unreachable', detail: err instanceof Error ? err.message : 'fetch failed' }
  }
}

export function metaAuthUrl(opts: { appId: string, configId: string, redirectUri: string, state: string }): string {
  const url = new URL(DIALOG)
  url.search = new URLSearchParams({
    client_id: opts.appId,
    redirect_uri: opts.redirectUri,
    config_id: opts.configId,
    response_type: 'code',
    override_default_response_type: 'true',
    state: opts.state,
  }).toString()
  return url.toString()
}

// Graph API call. Meta errors look like { error: { message, code, error_subcode } }.
export async function graph<T>(path: string, params: Record<string, string>, fetchImpl: FetchLike = fetch, init: RequestInit = {}): Promise<T> {
  const url = new URL(path.startsWith('https://') ? path : `${GRAPH}/${path.replace(/^\//, '')}`)
  url.search = new URLSearchParams(params).toString()
  let res: Response
  try {
    res = await fetchImpl(url.toString(), { signal: AbortSignal.timeout(30_000), ...init })
  }
  catch (err) {
    throw new MetaError(`Tidak bisa menghubungi Meta: ${err instanceof Error ? err.message : 'fetch failed'}`, null)
  }
  const data = await res.json().catch(() => null) as (T & { error?: { message?: string, code?: number, error_subcode?: number } }) | null
  if (!res.ok || !data || data.error) {
    const e = data?.error
    throw new MetaError((e?.message ?? `HTTP ${res.status}`).slice(0, 300), e?.code ?? null, e?.error_subcode ?? null, res.status)
  }
  return data
}

export interface MetaUserToken { accessToken: string, expiresAt: number | null }

// The code from the consent page is exchanged for a short-lived user token, then a long-lived one (about 60 days).
export async function exchangeMetaCode(opts: { appId: string, appSecret: string, redirectUri: string, code: string }, fetchImpl: FetchLike = fetch): Promise<MetaUserToken> {
  const short = await graph<{ access_token: string }>('oauth/access_token', { client_id: opts.appId, client_secret: opts.appSecret, redirect_uri: opts.redirectUri, code: opts.code }, fetchImpl)
  const long = await graph<{ access_token: string, expires_in?: number }>('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: opts.appId, client_secret: opts.appSecret, fb_exchange_token: short.access_token }, fetchImpl)
  return { accessToken: long.access_token, expiresAt: long.expires_in ? Date.now() + long.expires_in * 1000 : null }
}

export interface MetaGrant {
  scopes: string[]
  // IDs of the allowed Pages and Instagram accounts. null means the permission covers all assets.
  pages: string[] | null
  instagram: string[] | null
  expiresAt: number | null
  dataAccessExpiresAt: number | null
}

// Granted permissions and assets, from debug_token. /me/accounts can be empty even when a Page was granted
// (tested Nov 2026), so the Page list comes from granular_scopes.
export async function inspectMetaToken(opts: { appId: string, appSecret: string, token: string }, fetchImpl: FetchLike = fetch): Promise<MetaGrant> {
  const res = await graph<{ data: { is_valid?: boolean, scopes?: string[], granular_scopes?: { scope: string, target_ids?: string[] }[], expires_at?: number, data_access_expires_at?: number } }>(
    'debug_token', { input_token: opts.token, access_token: `${opts.appId}|${opts.appSecret}` }, fetchImpl)
  const d = res.data
  if (d.is_valid === false) throw new MetaError('Token Meta tidak berlaku.', 190)
  const targets = (scope: string) => {
    const g = d.granular_scopes?.find(s => s.scope === scope)
    if (!g) return []
    return g.target_ids ?? null
  }
  const union = (...lists: (string[] | null)[]) => lists.some(l => l === null) ? null : [...new Set(lists.flat() as string[])]
  return {
    scopes: d.scopes ?? [],
    pages: union(targets('pages_show_list'), targets('pages_manage_posts')),
    instagram: union(targets('instagram_basic'), targets('instagram_content_publish')),
    expiresAt: d.expires_at ? d.expires_at * 1000 : null,
    dataAccessExpiresAt: d.data_access_expires_at ? d.data_access_expires_at * 1000 : null,
  }
}

export interface MetaAccount {
  platform: 'facebook' | 'instagram'
  id: string
  name: string
  handle: string | null
  avatarUrl: string | null
  // Token used for publishing. Page token for Facebook and for Instagram linked to a Page, user token for
  // Instagram without a Page.
  token: string
  pageId: string | null
}

interface PageFields {
  id: string
  name: string
  username?: string
  access_token?: string
  picture?: { data?: { url?: string } }
  instagram_business_account?: { id: string, username?: string, name?: string, profile_picture_url?: string }
}
const PAGE_FIELDS = 'id,name,username,access_token,picture.type(large){url},instagram_business_account{id,username,name,profile_picture_url}'

// Pages and Instagram accounts we can publish to. Facebook needs pages_manage_posts, Instagram needs
// instagram_content_publish. Accounts without publish permission aren't saved.
export async function fetchMetaAccounts(userToken: string, grant: MetaGrant, fetchImpl: FetchLike = fetch): Promise<MetaAccount[]> {
  const canFacebook = grant.scopes.includes('pages_manage_posts')
  const canInstagram = grant.scopes.includes('instagram_content_publish')
  const listed = await graph<{ data: { id: string }[] }>('me/accounts', { fields: 'id', limit: '100', access_token: userToken }, fetchImpl)
    .then(r => r.data.map(p => p.id)).catch(() => [] as string[])
  const pageIds = [...new Set([...(grant.pages ?? []), ...listed])]

  const accounts: MetaAccount[] = []
  for (const id of pageIds) {
    const page = await graph<PageFields>(id, { fields: PAGE_FIELDS, access_token: userToken }, fetchImpl).catch(() => null)
    if (!page?.access_token) continue
    if (canFacebook) {
      accounts.push({ platform: 'facebook', id: page.id, name: page.name, handle: page.username ? `@${page.username}` : null, avatarUrl: page.picture?.data?.url ?? null, token: page.access_token, pageId: page.id })
    }
    const ig = page.instagram_business_account
    if (canInstagram && ig && (grant.instagram === null || grant.instagram.includes(ig.id))) {
      accounts.push({ platform: 'instagram', id: ig.id, name: ig.name || ig.username || ig.id, handle: ig.username ? `@${ig.username}` : null, avatarUrl: ig.profile_picture_url ?? null, token: page.access_token, pageId: page.id })
    }
  }

  // Instagram accounts that were granted but not found through a Page, read directly with the user token.
  if (canInstagram) {
    for (const igId of grant.instagram ?? []) {
      if (accounts.some(a => a.platform === 'instagram' && a.id === igId)) continue
      const ig = await graph<{ id: string, username?: string, name?: string, profile_picture_url?: string }>(igId, { fields: 'id,username,name,profile_picture_url', access_token: userToken }, fetchImpl).catch(() => null)
      if (ig) accounts.push({ platform: 'instagram', id: ig.id, name: ig.name || ig.username || ig.id, handle: ig.username ? `@${ig.username}` : null, avatarUrl: ig.profile_picture_url ?? null, token: userToken, pageId: null })
    }
  }
  return accounts
}
