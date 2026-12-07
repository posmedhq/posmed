// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { channels, contents, planLimits, targets, users, workspaces } from '../../server/db/schema'
import { billingPeriod, checkPostQuota, wibDay } from '../../server/publishing/plan-quota'
import { assertChannelRoom, ChannelLimitError, saveEachChannel } from '../../server/utils/channels'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-quota-')
// 31 Jan 2026 10:00 WIB, an anchor at the end of a month.
const ANCHOR = Date.UTC(2026, 0, 31, 3)
const T = Date.UTC(2026, 10, 12, 3)
const DAY = 86_400_000
let seq = 0

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(planLimits).values({ plan: 'free', postsPerMonth: 5, postsPerDay: 3, youtubeDaily: 1, maxChannels: 2, updatedAt: T })
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'free', billingAnchorAt: ANCHOR, createdAt: ANCHOR })
  // Two workspaces of the same owner share one quota.
  await db.insert(workspaces).values([
    { id: 'w1', slug: 'w1', name: 'W1', ownerUserId: 'u', createdAt: T },
    { id: 'w2', slug: 'w2', name: 'W2', ownerUserId: 'u', createdAt: T },
  ])
  await db.insert(channels).values([
    { id: 'yt', workspaceId: 'w1', platform: 'youtube', externalId: 'UC1', displayName: 'YT', createdAt: T, updatedAt: T },
    { id: 'ig', workspaceId: 'w2', platform: 'instagram', externalId: 'IG1', displayName: 'IG', createdAt: T, updatedAt: T },
  ])
})
beforeEach(async () => {
  await db.delete(contents)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function post(workspaceId: string, channelId: string, platform: 'youtube' | 'instagram', scheduledAt: number, status: 'scheduled' | 'draft' | 'cancelled' = 'scheduled') {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId, caption: 'x', source: 'manual', createdAt: T })
  await db.insert(targets).values({ id: `t${n}`, workspaceId, contentId: `c${n}`, channelId, platform, format: platform === 'youtube' ? 'short' : 'reels', scheduledAt, status, createdAt: T, updatedAt: T })
  return `t${n}`
}

describe('periode kuota', () => {
  it('hari WIB', () => {
    // 23:30 WIB on 12 Nov is still 12 Nov, 00:30 WIB on 13 Nov is the next day.
    const late = Date.UTC(2026, 10, 12, 16, 30)
    expect(wibDay(late)[0]).toBe(Date.UTC(2026, 10, 11, 17))
    expect(wibDay(late + 3_600_000)[0]).toBe(Date.UTC(2026, 10, 12, 17))
  })

  it('periode tagihan dari tanggal 31 jatuh ke akhir bulan pendek', () => {
    expect(billingPeriod(ANCHOR, Date.UTC(2026, 1, 15))).toEqual([ANCHOR, Date.UTC(2026, 1, 28, 3)])
    expect(billingPeriod(ANCHOR, Date.UTC(2026, 2, 5))).toEqual([Date.UTC(2026, 1, 28, 3), Date.UTC(2026, 2, 31, 3)])
  })
})

describe('kuota postingan per pemilik', () => {
  it('per hari dihitung lintas tim, draft dan batal tidak dihitung', async () => {
    await post('w1', 'yt', 'youtube', T)
    await post('w2', 'ig', 'instagram', T + 1000)
    await post('w2', 'ig', 'instagram', T + 2000, 'draft')
    await post('w2', 'ig', 'instagram', T + 3000, 'cancelled')
    expect(await checkPostQuota(db, 'w2', [{ scheduledAt: T + 5000, platform: 'instagram' }])).toBeNull()
    expect(await checkPostQuota(db, 'w2', [{ scheduledAt: T + 5000, platform: 'instagram' }, { scheduledAt: T + 6000, platform: 'instagram' }]))
      .toEqual({ code: 'post_limit_day', limit: 3 })
  })

  it('YouTube per hari dari paket', async () => {
    await post('w1', 'yt', 'youtube', T)
    expect(await checkPostQuota(db, 'w1', [{ scheduledAt: T + DAY / 4, platform: 'youtube' }])).toEqual({ code: 'youtube_limit_day', limit: 1 })
    expect(await checkPostQuota(db, 'w1', [{ scheduledAt: T + DAY, platform: 'youtube' }])).toBeNull()
  })

  it('pindah jadwal tidak menghitung target itu dua kali', async () => {
    const id = await post('w1', 'yt', 'youtube', T)
    expect(await checkPostQuota(db, 'w1', [{ scheduledAt: T + 60_000, platform: 'youtube' }], [id])).toBeNull()
  })

  it('per bulan', async () => {
    for (let i = 0; i < 5; i++) await post('w2', 'ig', 'instagram', T + i * DAY)
    expect(await checkPostQuota(db, 'w1', [{ scheduledAt: T + 6 * DAY, platform: 'instagram' }])).toEqual({ code: 'post_limit_month', limit: 5 })
  })
})

describe('batas akun sosmed', () => {
  it('dihitung lintas tim pemilik', async () => {
    await expect(assertChannelRoom(db, 'w1')).rejects.toBeInstanceOf(ChannelLimitError)
    expect(await saveEachChannel(['a'], () => assertChannelRoom(db, 'w1'))).toBe('channel_limit')
  })
})
