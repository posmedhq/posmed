// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { brands, channels, contents, targets, users, workspaces } from '../../server/db/schema'
import { CLASH_WINDOW_MS, findClashes, suggestFreeTime } from '../../server/publishing/clashes'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-clash-')
const T0 = Date.UTC(2026, 10, 10, 12, 0)
const MIN = 60_000
let seq = 0

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values([
    { id: 'ig', workspaceId: 'w', platform: 'instagram', externalId: 'ig1', displayName: 'ohkokbisa', createdAt: T0, updatedAt: T0 },
    { id: 'ig2', workspaceId: 'w', platform: 'instagram', externalId: 'ig2', displayName: 'lain', createdAt: T0, updatedAt: T0 },
  ])
  await db.insert(brands).values({ id: 'b', workspaceId: 'w', slug: 'okb', name: 'Oh Kok Bisa', timezone: 'Asia/Jakarta', createdAt: T0, updatedAt: T0 })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function post(at: number, status: 'scheduled' | 'draft' | 'cancelled' | 'published' = 'scheduled', channelId = 'ig') {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId: 'w', brandId: 'b', title: `Video ${n}`, source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `t${n}`, workspaceId: 'w', contentId: `c${n}`, channelId, platform: 'instagram', format: 'reel', scheduledAt: at, status, createdAt: T0, updatedAt: T0 })
  return `c${n}`
}

describe('bentrok jadwal', () => {
  it('saran jam melompati postingan berurutan sampai ada celah 30 menit', () => {
    expect(suggestFreeTime(T0, [])).toBe(T0)
    expect(suggestFreeTime(T0, [T0 + 10 * MIN])).toBe(T0 + 40 * MIN)
    expect(suggestFreeTime(T0, [T0 - 10 * MIN, T0 + 30 * MIN])).toBe(T0 + 60 * MIN)
  })

  it('hanya postingan aktif di akun yang sama dalam 30 menit yang dihitung', async () => {
    const own = await post(T0 + 10 * MIN)
    await post(T0 - 15 * MIN, 'draft')
    await post(T0 + 5 * MIN, 'cancelled')
    await post(T0 + 5 * MIN, 'scheduled', 'ig2')
    await post(T0 + CLASH_WINDOW_MS, 'published')
    const [clash] = await findClashes(db, 'w', [{ channelId: 'ig', at: T0 }])
    expect(clash).toMatchObject({ channelId: 'ig', others: [{ contentId: own, brand: 'Oh Kok Bisa', title: 'Video 1' }] })
    // 12.10 and 12.30 are taken, so the first free suggestion is 13.00.
    expect(clash!.suggestion).toBe(T0 + 60 * MIN)
    expect(await findClashes(db, 'w', [{ channelId: 'ig', at: T0 }], { excludeContentId: own })).toEqual([])
    expect(await findClashes(db, 'w', [{ channelId: 'ig', at: T0 + 3 * 3_600_000 }])).toEqual([])
  })
})
