// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { brandChannels, brands, channels, platformCredentials, storageConfigs, users, workspaces } from '../../server/db/schema'
import { loadOnboarding } from '../../server/publishing/onboarding'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-onboarding-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('Setup awal', () => {
  it('workspace baru belum menyelesaikan langkah apa pun, cloud tanpa penyimpanan dan app', async () => {
    const ce = await loadOnboarding(db, 'w', 'ce')
    expect(ce.steps.map(s => s.key)).toEqual(['storage', 'apps', 'accounts', 'brand', 'video', 'apiKey'])
    expect(ce).toMatchObject({ done: 0, total: 5, complete: false })
    const cloud = await loadOnboarding(db, 'w', 'cloud')
    expect(cloud.steps.map(s => s.key)).toEqual(['accounts', 'brand', 'video', 'apiKey'])
    expect(cloud.total).toBe(3)
  })

  it('langkah tercentang dari data, penyimpanan belum dites ditandai pending, brand tanpa akun belum siap', async () => {
    await db.insert(storageConfigs).values({ workspaceId: 'w', driver: 'local', status: 'untested', createdAt: NOW, updatedAt: NOW } as never)
    await db.insert(platformCredentials).values({ id: 'g', workspaceId: 'w', platform: 'google', clientId: 'g', clientSecretEnc: 'x', status: 'ok', createdAt: NOW, updatedAt: NOW })
    await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'Y', displayName: 'Oh Kok Bisa', status: 'active', createdAt: NOW, updatedAt: NOW })
    await db.insert(brands).values({ id: 'b', workspaceId: 'w', slug: 'ohkokbisa', name: 'Oh Kok Bisa', timezone: 'Asia/Jakarta', createdAt: NOW, updatedAt: NOW })
    let s = await loadOnboarding(db, 'w', 'ce')
    const by = Object.fromEntries(s.steps.map(x => [x.key, x]))
    expect(by.storage).toMatchObject({ done: false, pending: true })
    expect(by.apps).toMatchObject({ done: true, count: 1 })
    expect(by.accounts).toMatchObject({ done: true, count: 1 })
    expect(by.brand!.done).toBe(false)
    await db.insert(brandChannels).values({ brandId: 'b', channelId: 'yt', defaultTime: '07:00', position: 0, createdAt: NOW })
    s = await loadOnboarding(db, 'w', 'ce')
    expect(s.steps.find(x => x.key === 'brand')!.done).toBe(true)
    expect(s.done).toBe(3)
  })
})
