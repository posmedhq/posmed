// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { brands, channels, contents, targets, users, workspaces } from '../../server/db/schema'
import { loadDashboard } from '../../server/publishing/dashboard'
import type { TargetRow } from '../../server/publishing/types'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-dashboard-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values([
    { id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW },
    { id: 'lain', slug: 'lain', name: 'Lain', ownerUserId: 'u', createdAt: NOW },
  ])
  await db.insert(brands).values({ id: 'b', workspaceId: 'w', slug: 'ohkokbisa', name: 'Oh Kok Bisa', timezone: 'Asia/Jakarta', createdAt: NOW, updatedAt: NOW })
  await db.insert(channels).values({ id: 'tt', workspaceId: 'w', platform: 'tiktok', externalId: 'o1', displayName: 'TT', handle: 'akun', createdAt: NOW, updatedAt: NOW })

  let n = 0
  const add = async (workspaceId: string, status: TargetRow['status'], scheduledAt: number, createdAt = NOW - DAY) => {
    const id = `${workspaceId}-${++n}`
    await db.insert(contents).values({ id, workspaceId, brandId: workspaceId === 'w' ? 'b' : null, title: `Video ${n}`, source: 'manual', createdAt })
    await db.insert(targets).values({ id, workspaceId, contentId: id, channelId: workspaceId === 'w' ? 'tt' : null, platform: 'tiktok', format: 'short', scheduledAt, status, createdAt, updatedAt: NOW - HOUR })
  }
  await add('w', 'scheduled', NOW + HOUR)
  await add('w', 'scheduled', NOW + 6 * DAY)
  await add('w', 'publishing', NOW + 2 * HOUR)
  // Beyond the next 7 days, so it doesn't count as upcoming.
  await add('w', 'scheduled', NOW + 8 * DAY)
  await add('w', 'draft', NOW + DAY)
  await add('w', 'failed', NOW - 2 * DAY)
  await add('w', 'expired', NOW - 3 * DAY)
  await add('w', 'awaiting_manual', NOW - 5 * HOUR, NOW - 2 * HOUR)
  await add('w', 'published', NOW - DAY)
  // Other workspaces are not counted.
  await add('lain', 'failed', NOW - DAY, NOW)
  await add('lain', 'scheduled', NOW + HOUR, NOW)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('loadDashboard', () => {
  it('menghitung akan tayang 7 hari, menunggu manual, dan gagal hanya di workspace sendiri', async () => {
    const d = await loadDashboard(db, 'w', NOW)
    expect(d.counts).toEqual({ upcoming: 3, manual: 1, failed: 2 })
    expect(d.setup).toEqual({ channels: 1, brands: 1 })
  })

  it('daftar perlu tindakan mendahulukan inbox TikTok, lalu yang gagal urut jadwal', async () => {
    const d = await loadDashboard(db, 'w', NOW)
    expect(d.attention.map(a => a.status)).toEqual(['awaiting_manual', 'expired', 'failed'])
    expect(d.attention[0]).toMatchObject({ title: expect.stringContaining('Video'), brand: { name: 'Oh Kok Bisa' }, channel: { handle: 'akun' }, expiresAt: expect.any(Number) })
  })

  it('waktu video terakhir masuk', async () => {
    expect((await loadDashboard(db, 'w', NOW)).lastContentAt).toBe(NOW - 2 * HOUR)
    expect((await loadDashboard(db, 'kosong', NOW))).toMatchObject({ counts: { upcoming: 0, manual: 0, failed: 0 }, attention: [], lastContentAt: null })
  })
})
