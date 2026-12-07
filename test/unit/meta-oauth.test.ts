// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { exchangeMetaCode, fetchMetaAccounts, inspectMetaToken, MetaError, metaAuthUrl, type FetchLike } from '../../server/platforms/meta'

// Fake Graph API: routes are matched on the path, parameters are read from the query.
function fakeGraph(routes: Record<string, (q: URLSearchParams) => unknown>): FetchLike & { calls: string[] } {
  const calls: string[] = []
  const f = (async (url: string) => {
    const u = new URL(url)
    const path = u.pathname.replace(/^\/v\d+\.\d+\//, '')
    calls.push(path)
    const handler = routes[path]
    if (!handler) return Response.json({ error: { message: `tidak ada rute ${path}`, code: 100 } }, { status: 400 })
    const body = handler(u.searchParams)
    return body instanceof Response ? body : Response.json(body)
  }) as FetchLike & { calls: string[] }
  f.calls = calls
  return f
}

describe('OAuth Meta', () => {
  it('URL izin memakai config_id, bukan scope', () => {
    const url = new URL(metaAuthUrl({ appId: '111', configId: '222', redirectUri: 'https://posmed.web.id/api/oauth/callback', state: 's' }))
    expect(url.pathname).toMatch(/^\/v\d+\.\d+\/dialog\/oauth$/)
    expect(url.hostname).toBe('business.facebook.com')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: '111', config_id: '222', response_type: 'code', state: 's' })
    expect(url.searchParams.has('scope')).toBe(false)
  })

  it('code ditukar ke token jangka pendek lalu jangka panjang', async () => {
    const f = fakeGraph({
      'oauth/access_token': q => q.get('grant_type') === 'fb_exchange_token'
        ? { access_token: `long-${q.get('fb_exchange_token')}`, expires_in: 5_184_000 }
        : { access_token: `short-${q.get('code')}` },
    })
    const t = await exchangeMetaCode({ appId: 'a', appSecret: 'b', redirectUri: 'r', code: 'c1' }, f)
    expect(t.accessToken).toBe('long-short-c1')
    expect(t.expiresAt! - Date.now()).toBeGreaterThan(59 * 24 * 3600_000)
  })

  it('aset dibaca dari granular_scopes, tanpa target_ids berarti semua', async () => {
    const f = fakeGraph({
      debug_token: () => ({ data: { is_valid: true, scopes: ['pages_show_list', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'], granular_scopes: [
        { scope: 'pages_show_list', target_ids: ['p1'] }, { scope: 'pages_manage_posts', target_ids: ['p1', 'p2'] }, { scope: 'instagram_basic' }, { scope: 'instagram_content_publish' },
      ], expires_at: 2_000_000_000, data_access_expires_at: 2_100_000_000 } }),
    })
    const g = await inspectMetaToken({ appId: 'a', appSecret: 'b', token: 't' }, f)
    expect(g.pages).toEqual(['p1', 'p2'])
    expect(g.instagram).toBeNull()
    expect(g.expiresAt).toBe(2_000_000_000_000)
  })

  it('Page dari granular_scopes walau /me/accounts kosong, Instagram lewat Page dan tanpa Page', async () => {
    const f = fakeGraph({
      'me/accounts': () => ({ data: [] }),
      'p1': () => ({ id: 'p1', name: 'Toko Uji', username: 'tokouji', access_token: 'page-1', picture: { data: { url: 'https://img/p1' } }, instagram_business_account: { id: 'ig1', username: 'tokouji.id', profile_picture_url: 'https://img/ig1' } }),
      'p2': () => ({ id: 'p2', name: 'Tanpa token' }),
      'ig9': () => ({ id: 'ig9', username: 'studio.contoh' }),
    })
    const grant = { scopes: ['pages_manage_posts', 'instagram_content_publish'], pages: ['p1', 'p2'], instagram: ['ig1', 'ig9'], expiresAt: null, dataAccessExpiresAt: null }
    const accounts = await fetchMetaAccounts('user-tok', grant, f)
    expect(accounts).toEqual([
      { platform: 'facebook', id: 'p1', name: 'Toko Uji', handle: '@tokouji', avatarUrl: 'https://img/p1', token: 'page-1', pageId: 'p1' },
      { platform: 'instagram', id: 'ig1', name: 'tokouji.id', handle: '@tokouji.id', avatarUrl: 'https://img/ig1', token: 'page-1', pageId: 'p1' },
      { platform: 'instagram', id: 'ig9', name: 'studio.contoh', handle: '@studio.contoh', avatarUrl: null, token: 'user-tok', pageId: null },
    ])
  })

  it('tanpa izin publish, akun platform itu tidak disimpan', async () => {
    const f = fakeGraph({
      'me/accounts': () => ({ data: [{ id: 'p1' }] }),
      'p1': () => ({ id: 'p1', name: 'Toko', access_token: 'page-1', instagram_business_account: { id: 'ig1', username: 'toko' } }),
    })
    const accounts = await fetchMetaAccounts('u', { scopes: ['instagram_content_publish'], pages: [], instagram: null, expiresAt: null, dataAccessExpiresAt: null }, f)
    expect(accounts.map(a => a.platform)).toEqual(['instagram'])
  })

  it('error Meta dibaca beserta kodenya, 190 berarti perlu hubungkan ulang', async () => {
    const f = fakeGraph({ debug_token: () => Response.json({ error: { message: 'Session has expired', code: 190, error_subcode: 463 } }, { status: 400 }) })
    const err = await inspectMetaToken({ appId: 'a', appSecret: 'b', token: 't' }, f).catch(e => e)
    expect(err).toBeInstanceOf(MetaError)
    expect(err).toMatchObject({ code: 190, subcode: 463, reauth: true })
  })
})
