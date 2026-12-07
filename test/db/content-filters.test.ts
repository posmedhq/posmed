// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { channels, contents, targets, users, workspaces } from '../../server/db/schema'
import { loadContents } from '../../server/publishing/views'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-content-filters-')
const T0 = Date.UTC(2026, 10, 9, 3, 0)

type Status = typeof targets.$inferInsert.status
async function post(id: string, title: string | null, text: string | null, statuses: Status[]) {
  await db.insert(contents).values({ id, workspaceId: 'w', title, text, source: 'manual', createdAt: T0 })
  for (const [i, status] of statuses.entries()) {
    await db.insert(targets).values({ id: `${id}-${i}`, workspaceId: 'w', contentId: id, channelId: `yt${i}`, platform: 'youtube', format: 'short', scheduledAt: T0, status, createdAt: T0, updatedAt: T0 })
  }
}

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values([0, 1].map(i => ({ id: `yt${i}`, workspaceId: 'w', platform: 'youtube' as const, externalId: `UC${i}`, displayName: 'JITI', createdAt: T0, updatedAt: T0 })))
  await post('gajah', 'Gajah', 'Raksasa lembut', ['published'])
  await post('es', 'Kenapa es batu bening?', null, ['scheduled', 'failed'])
  await post('persen', null, 'Diskon 50% hari ini', ['draft'])
  await post('lama', 'Kucing', null, ['expired'])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

const ids = async (opts: Parameters<typeof loadContents>[2]) => (await loadContents(db, 'w', opts)).map(c => c.id).sort()

describe('loadContents filters', () => {
  it('matches a status group when any target is in it', async () => {
    expect(await ids({ status: 'published' })).toEqual(['gajah'])
    expect(await ids({ status: 'scheduled' })).toEqual(['es'])
    expect(await ids({ status: 'failed' })).toEqual(['es', 'lama'])
    expect(await ids({ status: 'cancelled' })).toEqual([])
  })

  it('searches title and caption without caring about case', async () => {
    expect(await ids({ search: 'GAJAH' })).toEqual(['gajah'])
    expect(await ids({ search: 'lembut' })).toEqual(['gajah'])
    expect(await ids({ search: 'batu' })).toEqual(['es'])
  })

  it('treats % and _ as plain characters', async () => {
    expect(await ids({ search: '50%' })).toEqual(['persen'])
    expect(await ids({ search: '%' })).toEqual(['persen'])
    expect(await ids({ search: '_' })).toEqual([])
  })

  it('combines status and search', async () => {
    expect(await ids({ status: 'failed', search: 'kucing' })).toEqual(['lama'])
  })
})
