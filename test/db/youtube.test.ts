// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, jobs, notifications, platformQuota, systemLogs, targets, users, workspaces } from '../../server/db/schema'
import { runPublishing } from '../../server/publishing/engine'
import { markYouTubeExhausted, nextPacificReset, pacificDay, reserveYouTubeUpload, youtubeUsage } from '../../server/publishing/quota'
import { deliverNotifications } from '../../server/notifications/deliver'
import { PublishError, type PublishAdapter } from '../../server/publishing/types'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-yt-')
// 10 Nov 2026 08.00 UTC = the evening of 9 Nov 2026 Pacific time (PST, UTC-8).
const T0 = Date.UTC(2026, 10, 10, 8, 0)
const MIN = 60_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI', createdAt: T0, updatedAt: T0 })
})
beforeEach(async () => {
  await db.delete(contents)
  await db.delete(platformQuota)
  await db.delete(notifications)
  await db.delete(systemLogs)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('kuota YouTube', () => {
  it('hari dan jam reset mengikuti waktu Pasifik', () => {
    expect(pacificDay(T0)).toBe('2026-11-10')
    expect(pacificDay(Date.UTC(2026, 10, 10, 7, 59))).toBe('2026-11-09')
    // Next reset is 11 Nov 00.00 PST = 11 Nov 08.00 UTC = 15.00 WIB.
    expect(nextPacificReset(T0)).toBe(Date.UTC(2026, 10, 11, 8, 0))
  })

  it('pemesanan bersamaan tidak melewati batas, sisanya dihitung tertunda', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => reserveYouTubeUpload(db, 'app', 2, T0)))
    expect(results.filter(Boolean)).toHaveLength(2)
    expect(await youtubeUsage(db, 'app', T0)).toMatchObject({ uploads: 2, unitsUsed: 200, deferred: 3, exhausted: false })
    // Another project and the next day each have their own quota.
    expect(await reserveYouTubeUpload(db, 'app-lain', 2, T0)).toBe(true)
    expect(await reserveYouTubeUpload(db, 'app', 2, nextPacificReset(T0))).toBe(true)
  })

  it('ditandai habis oleh YouTube, upload lain hari itu ikut ditunda', async () => {
    await markYouTubeExhausted(db, 'app', T0)
    expect(await reserveYouTubeUpload(db, 'app', 100, T0)).toBe(false)
    expect(await youtubeUsage(db, 'app', T0)).toMatchObject({ exhausted: true, deferred: 2 })
  })
})

async function schedule(scheduledAt: number) {
  await db.insert(contents).values({ id: 'c1', workspaceId: 'w', title: 'Video YT', source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: 't1', workspaceId: 'w', contentId: 'c1', channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: 'j1', targetId: 't1', runAt: T0, state: 'queued', attempt: 1, createdAt: T0 })
}

describe('engine dengan adapter yang menerbitkan nanti', () => {
  it('checkpoint yang disimpan di tengah langkah dibawa ke percobaan berikutnya', async () => {
    await schedule(T0 + 30 * MIN)
    const adapter: PublishAdapter = {
      async step(ctx) {
        await ctx.saveCheckpoint({ session: 'https://upload/s1', offset: 0 })
        throw new PublishError('youtube_temporary', 'putus', false)
      },
    }
    await runPublishing(db, { adapterFor: () => adapter, now: T0 })
    const list = await db.select().from(jobs).where(eq(jobs.targetId, 't1'))
    expect(list.find(j => j.attempt === 2)?.checkpointJson).toBe(JSON.stringify({ session: 'https://upload/s1', offset: 0 }))
  })

  it('publishAt: target selesai saat upload, notifikasi dan Telegram baru muncul di jam tayang', async () => {
    const at = T0 + 30 * MIN
    await schedule(at)
    const adapter: PublishAdapter = { step: async () => ({ kind: 'published', postId: 'vid', postUrl: 'https://www.youtube.com/shorts/vid', publishedAt: at, warning: { code: 'youtube_thumbnail_forbidden', message: 'Cover ditolak' } }) }
    await runPublishing(db, { adapterFor: () => adapter, now: T0 })
    const [t] = await db.select().from(targets).where(eq(targets.id, 't1'))
    expect(t).toMatchObject({ status: 'published', publishedAt: at, platformPostId: 'vid', warningCode: 'youtube_thumbnail_forbidden', warning: 'Cover ditolak' })
    const [n] = await db.select().from(notifications)
    expect(n!.createdAt).toBe(at)
    expect((await db.select().from(systemLogs)).map(l => l.code).sort()).toEqual(['publish_scheduled', 'publish_warning'])

    // Telegram isn't sent before the publish time, and is sent after it.
    const sent: string[] = []
    const fetchImpl = async (_url: string, init: RequestInit) => {
      sent.push(String(init.body))
      return Response.json({ ok: true, result: {} })
    }
    const opts = { encryptionKey: Buffer.alloc(32, 1).toString('base64'), origin: null, fetchImpl }
    expect(await deliverNotifications(db, { ...opts, now: T0 })).toMatchObject({ skipped: 0, sent: 0 })
    expect(await deliverNotifications(db, { ...opts, now: at })).toMatchObject({ skipped: 1 })
  })
})

describe('batas Reels Facebook per 24 jam', () => {
  it('slot penuh setelah 30 target terkirim, kosong lagi setelah yang tertua lewat 24 jam', async () => {
    const { facebookNextSlot } = await import('../../server/publishing/limits')
    await db.insert(channels).values({ id: 'fb', workspaceId: 'w', platform: 'facebook', externalId: 'page1', displayName: 'Page', createdAt: T0, updatedAt: T0 }).onConflictDoNothing()
    await db.insert(contents).values(Array.from({ length: 30 }, (_, i) => ({ id: `cf${i}`, workspaceId: 'w', title: 'FB', source: 'manual' as const, createdAt: T0 })))
    await db.insert(targets).values(Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, workspaceId: 'w', contentId: `cf${i}`, channelId: 'fb', platform: 'facebook' as const, format: 'reels' as const, scheduledAt: T0, status: 'published' as const, createdAt: T0, updatedAt: T0 + i * MIN })))
    expect(await facebookNextSlot(db, 'fb', 'baru', 30, T0 + 60 * MIN)).toBe(T0 + 24 * 60 * MIN)
    // A target that is being processed doesn't count itself.
    expect(await facebookNextSlot(db, 'fb', 'f5', 30, T0 + 60 * MIN)).toBeNull()
    expect(await facebookNextSlot(db, 'fb', 'baru', 30, T0 + 24 * 60 * MIN + 1)).toBeNull()
  })
})
