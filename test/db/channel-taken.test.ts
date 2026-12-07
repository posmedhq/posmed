// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { channels, users, workspaces } from '../../server/db/schema'
import { isUniqueViolation } from '../../server/db/helpers'
import { saveEachChannel } from '../../server/utils/channels'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-taken-')
const T0 = Date.UTC(2026, 10, 12)

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  // The cloud's rule: one social account per instance, not just per workspace.
  await client.execute('CREATE UNIQUE INDEX channels_platform_external ON channels (platform, external_id)')
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values([
    { id: 'a', slug: 'a', name: 'A', ownerUserId: 'u', createdAt: T0 },
    { id: 'b', slug: 'b', name: 'B', ownerUserId: 'u', createdAt: T0 },
  ])
  await db.insert(channels).values({ id: 'c1', workspaceId: 'a', platform: 'youtube', externalId: 'UC1', displayName: 'Satu', createdAt: T0, updatedAt: T0 })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

const insertInB = (externalId: string) => db.insert(channels).values({ id: `b-${externalId}`, workspaceId: 'b', platform: 'youtube', externalId, displayName: externalId, createdAt: T0, updatedAt: T0 })

describe('satu akun sosmed untuk satu tim', () => {
  it('indeks cloud menolak akun yang sama di tim lain sebagai unique violation', async () => {
    const err = await insertInB('UC1').then(() => null, (e: unknown) => e)
    expect(isUniqueViolation(err)).toBe(true)
  })

  it('taken kalau semua sudah dipakai, connected_some kalau sebagian', async () => {
    expect(await saveEachChannel(['UC1'], insertInB)).toBe('taken')
    expect(await saveEachChannel(['UC1', 'UC2'], insertInB)).toBe('connected_some')
    expect(await saveEachChannel(['UC3'], insertInB)).toBe('connected')
  })

  it('error lain tetap dilempar', async () => {
    await expect(saveEachChannel(['x'], () => Promise.reject(new Error('jaringan')))).rejects.toThrow('jaringan')
  })
})
