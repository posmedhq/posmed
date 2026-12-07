// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, channelTokens, notifications, platformCredentials, systemLogs, users, workspaces } from '../../server/db/schema'
import { checkMetaTokens } from '../../server/publishing/meta-health'
import { markChannelReauth } from '../../server/notifications/reauth'
import { encryptSecret } from '../../server/utils/secrets'
import type { FetchLike } from '../../server/platforms/meta'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-meta-health-')
const KEY = Buffer.alloc(32, 7).toString('base64')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const DAY = 24 * 60 * 60_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(platformCredentials).values([
    { id: 'pf', workspaceId: 'w', platform: 'facebook', clientId: 'app1', clientSecretEnc: await encryptSecret('rahasia', KEY), status: 'ok', createdAt: T0, updatedAt: T0 },
    { id: 'pi', workspaceId: 'w', platform: 'instagram', clientId: 'app1', clientSecretEnc: await encryptSecret('rahasia', KEY), status: 'ok', createdAt: T0, updatedAt: T0 },
  ])
})
beforeEach(async () => {
  await db.delete(channels)
  await db.delete(notifications)
  await db.delete(systemLogs)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function account(id: string, platform: 'facebook' | 'instagram', token: string, extra: Record<string, unknown> = {}) {
  await db.insert(channels).values({ id, workspaceId: 'w', platform, externalId: `x-${id}`, displayName: id, handle: `@${id}`, createdAt: T0, updatedAt: T0 })
  await db.insert(channelTokens).values({ channelId: id, accessTokenEnc: await encryptSecret(token, KEY), extraJson: JSON.stringify(extra) })
}

// Fake debug_token: the result depends on the token being inspected.
function fakeDebug(byToken: Record<string, unknown>): FetchLike & { calls: number } {
  const f = (async (url: string) => {
    f.calls++
    const u = new URL(url)
    expect(u.searchParams.get('access_token')).toBe('app1|rahasia')
    const r = byToken[u.searchParams.get('input_token')!]
    if (r === 'network') throw new TypeError('fetch failed')
    if (r === 'revoked') return Response.json({ error: { message: 'Error validating access token: The user has not authorized application', code: 190 } }, { status: 400 })
    return Response.json({ data: r })
  }) as FetchLike & { calls: number }
  f.calls = 0
  return f
}

describe('cek token Meta mingguan', () => {
  it('token sehat dicatat, token dicabut atau izin hilang ditandai perlu dihubungkan ulang dengan notifikasi', async () => {
    await account('sehat', 'facebook', 'tok-sehat')
    await account('dicabut', 'facebook', 'tok-dicabut')
    await account('tanpaizin', 'instagram', 'tok-tanpaizin')
    await account('putus', 'instagram', 'tok-putus')
    const f = fakeDebug({
      'tok-sehat': { is_valid: true, scopes: ['pages_manage_posts'], expires_at: 0, data_access_expires_at: (T0 + 80 * DAY) / 1000 },
      'tok-dicabut': 'revoked',
      'tok-tanpaizin': { is_valid: true, scopes: ['instagram_basic'] },
      'tok-putus': 'network',
    })
    expect(await checkMetaTokens(db, { now: T0, encryptionKey: KEY, fetchImpl: f })).toEqual({ checked: 3, reauth: 2, failed: 1 })

    const status = Object.fromEntries((await db.select().from(channels)).map(c => [c.id, c.status]))
    expect(status).toEqual({ sehat: 'active', dicabut: 'reauth_required', tanpaizin: 'reauth_required', putus: 'active' })
    const notes = await db.select().from(notifications)
    expect(notes.map(n => n.event)).toEqual(['reauth_required', 'reauth_required'])
    expect(notes.map(n => JSON.parse(n.dataJson!).channel).sort()).toEqual(['@dicabut', '@tanpaizin'])
    expect((await db.select().from(systemLogs)).every(l => l.code === 'channel_reauth_required' && l.refType === 'channel')).toBe(true)

    // A healthy account isn't checked again for a week, one that failed on the network is checked again the next hour.
    f.calls = 0
    await checkMetaTokens(db, { now: T0 + 60 * 60_000, encryptionKey: KEY, fetchImpl: f })
    expect(f.calls).toBe(1)
    f.calls = 0
    await checkMetaTokens(db, { now: T0 + 7 * DAY + 1, encryptionKey: KEY, fetchImpl: f })
    expect(f.calls).toBe(2)
  })

  it('token user Instagram yang sudah kedaluwarsa ditandai perlu dihubungkan ulang', async () => {
    await account('lama', 'instagram', 'tok-lama')
    const f = fakeDebug({ 'tok-lama': { is_valid: true, scopes: ['instagram_content_publish'], expires_at: (T0 - DAY) / 1000 } })
    expect(await checkMetaTokens(db, { now: T0, encryptionKey: KEY, fetchImpl: f })).toMatchObject({ reauth: 1 })
  })

  it('menandai dua kali hanya membuat satu notifikasi', async () => {
    await account('dobel', 'facebook', 'tok')
    expect(await Promise.all([markChannelReauth(db, 'dobel', 'a', T0), markChannelReauth(db, 'dobel', 'b', T0)])).toEqual(expect.arrayContaining([true, false]))
    expect(await db.select().from(notifications)).toHaveLength(1)
    const [tok] = await db.select().from(channelTokens).where(eq(channelTokens.channelId, 'dobel'))
    expect(['a', 'b']).toContain(tok!.lastError)
  })
})
