// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterEach, describe, expect, it, vi } from 'vitest'
import { exchangeGoogleCode, fetchYouTubeChannels, GoogleError, googleAuthUrl, revokeGoogleToken, testGoogleCredentials } from '../../server/platforms/google'
import { testThreadsCredentials } from '../../server/platforms/threads'
import { safeRedirect } from '../../server/utils/oauth'

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('testGoogleCredentials', () => {
  it('menganggap invalid_grant sebagai client yang dikenali', async () => {
    stubFetch(400, { error: 'invalid_grant' })
    expect(await testGoogleCredentials('id', 'secret', 'https://x.id/api/oauth/callback')).toEqual({ ok: true })
  })

  it('melaporkan invalid_client', async () => {
    stubFetch(401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' })
    expect(await testGoogleCredentials('id', 'salah', 'https://x.id/api/oauth/callback')).toEqual({ ok: false, reason: 'invalid_client', detail: 'The OAuth client was not found.' })
  })

  it('melaporkan server yang tidak bisa dihubungi', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('getaddrinfo ENOTFOUND')
    }))
    expect(await testGoogleCredentials('id', 'secret', 'https://x.id/cb')).toMatchObject({ ok: false, reason: 'unreachable' })
  })
})

describe('googleAuthUrl', () => {
  it('meminta refresh token, scope youtube, dan PKCE S256', () => {
    const url = new URL(googleAuthUrl({ clientId: 'cid', redirectUri: 'https://x.id/api/oauth/callback', state: 'st', codeChallenge: 'ch' }))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'cid',
      redirect_uri: 'https://x.id/api/oauth/callback',
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      prompt: 'consent',
      state: 'st',
      code_challenge: 'ch',
      code_challenge_method: 'S256',
    })
  })
})

describe('exchangeGoogleCode', () => {
  it('mengirim code_verifier dan mengembalikan token', async () => {
    const fn = stubFetch(200, { access_token: 'ya29', refresh_token: '1//r', expires_in: 3599, scope: 'https://www.googleapis.com/auth/youtube' })
    const before = Date.now()
    const tokens = await exchangeGoogleCode({ clientId: 'c', clientSecret: 's', redirectUri: 'https://x.id/cb', code: 'abc', codeVerifier: 'ver' })
    expect(tokens).toMatchObject({ accessToken: 'ya29', refreshToken: '1//r', scope: 'https://www.googleapis.com/auth/youtube' })
    expect(tokens.expiresAt).toBeGreaterThanOrEqual(before + 3599_000)
    const body = (fn.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams
    expect(body.get('code_verifier')).toBe('ver')
    expect(body.get('grant_type')).toBe('authorization_code')
  })

  it('melempar GoogleError dengan kode dari Google', async () => {
    stubFetch(400, { error: 'invalid_grant', error_description: 'Bad Request' })
    const err = await exchangeGoogleCode({ clientId: 'c', clientSecret: 's', redirectUri: 'r', code: 'x', codeVerifier: 'v' }).catch(e => e)
    expect(err).toBeInstanceOf(GoogleError)
    expect(err.code).toBe('invalid_grant')
  })
})

describe('fetchYouTubeChannels', () => {
  it('memetakan channel dan menerima daftar kosong', async () => {
    stubFetch(200, { items: [{ id: 'UC1', snippet: { title: 'Oh Kok Bisa', customUrl: '@ohkokbisa', thumbnails: { default: { url: 'https://yt3/a.jpg' } } } }] })
    expect(await fetchYouTubeChannels('t')).toEqual([{ id: 'UC1', title: 'Oh Kok Bisa', handle: '@ohkokbisa', avatarUrl: 'https://yt3/a.jpg' }])
    stubFetch(200, {})
    expect(await fetchYouTubeChannels('t')).toEqual([])
  })
})

describe('revokeGoogleToken', () => {
  it('tidak memanggil Google kalau token kosong', async () => {
    const fn = stubFetch(200, {})
    await revokeGoogleToken('')
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('safeRedirect', () => {
  it('hanya menerima path di situs ini', () => {
    expect(safeRedirect('/accounts')).toBe('/accounts')
    expect(safeRedirect('/brand/1?x=1')).toBe('/brand/1?x=1')
    expect(safeRedirect('//evil.com')).toBe('/accounts')
    expect(safeRedirect('/\\evil.com')).toBe('/accounts')
    expect(safeRedirect('https://evil.com')).toBe('/accounts')
    expect(safeRedirect(null)).toBe('/accounts')
  })
})

describe('testThreadsCredentials', () => {
  it('memakai client_credentials di graph.threads.com', async () => {
    const fn = stubFetch(200, { access_token: 'TH|123', token_type: 'bearer' })
    expect(await testThreadsCredentials('app', 'secret')).toEqual({ ok: true })
    const url = new URL(String((fn.mock.calls[0] as unknown as [URL])[0]))
    expect(url.host).toBe('graph.threads.com')
    expect(url.searchParams.get('grant_type')).toBe('client_credentials')
  })

  it('melaporkan App ID atau secret yang salah', async () => {
    stubFetch(400, { error: { message: 'Error validating client secret.', code: 1 } })
    expect(await testThreadsCredentials('app', 'salah')).toMatchObject({ ok: false, reason: 'invalid_client' })
  })
})
