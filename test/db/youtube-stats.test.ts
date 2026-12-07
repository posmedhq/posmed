// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, targets, users, workspaces } from '../../server/db/schema'
import { collectYouTubeStats } from '../../server/publishing/stats'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-stats-')
const NOW = Date.UTC(2026, 10, 22, 6)
const HOUR = 3_600_000
const DAY = 24 * HOUR

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'YT', createdAt: NOW, updatedAt: NOW })
  await db.insert(contents).values(['fresh', 'older', 'old', 'stale'].map(id => ({ id: `c-${id}`, workspaceId: 'w', caption: 'x', source: 'manual' as const, createdAt: NOW })))
  const t = (id: string, publishedAt: number, extra: Partial<typeof targets.$inferInsert> = {}) => ({ id, workspaceId: 'w', contentId: `c-${id}`, channelId: 'yt', platform: 'youtube' as const, format: 'short' as const, scheduledAt: publishedAt, status: 'published' as const, platformPostId: `v-${id}`, publishedAt, createdAt: NOW, updatedAt: NOW, ...extra })
  await db.insert(targets).values([
    t('fresh', NOW - HOUR),
    // Checked 2 hours ago, older than 2 days: not due until 6 hours have passed.
    t('older', NOW - 5 * DAY, { statsAt: NOW - 2 * HOUR }),
    // Older than 30 days: weekly. Checked 2 days ago is not due, checked 8 days ago is.
    t('old', NOW - 40 * DAY, { statsAt: NOW - 2 * DAY }),
    t('stale', NOW - 40 * DAY, { statsAt: NOW - 8 * DAY }),
  ])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('statistik YouTube', () => {
  it('hanya postingan yang jatuh tempo, satu panggilan per channel', async () => {
    const calls: string[][] = []
    const res = await collectYouTubeStats(db, {
      now: NOW,
      token: async () => 'tok',
      fetchStats: async (_t, ids) => {
        calls.push(ids)
        return new Map(ids.map(id => [id, { views: 1200, likes: 34, comments: 5 }]))
      },
    })
    expect(calls).toEqual([['v-fresh', 'v-stale']])
    expect(res).toEqual({ updated: 2, failed: 0 })
    const [row] = await db.select().from(targets).where(eq(targets.id, 'fresh'))
    expect(JSON.parse(row!.statsJson!)).toEqual({ views: 1200, likes: 34, comments: 5 })
    expect(row!.statsAt).toBe(NOW)
  })

  it('gagal membaca tidak menghapus angka lama', async () => {
    const res = await collectYouTubeStats(db, { now: NOW + 7 * HOUR, token: async () => 'tok', fetchStats: async () => {
      throw new Error('quota')
    } })
    expect(res.failed).toBeGreaterThan(0)
    const [row] = await db.select().from(targets).where(eq(targets.id, 'fresh'))
    expect(JSON.parse(row!.statsJson!).views).toBe(1200)
  })
})
