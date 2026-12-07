// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, planLimits, storageConfigs, systemLogs, targets, users, workspaces } from '../../server/db/schema'
import { deletableMedia, expiredMedia, mediaUsage, purgeMedia, retentionDaysFor, runRetention } from '../../server/publishing/retention'
import { retryTarget } from '../../server/publishing/targets'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-retention-')
const T0 = Date.UTC(2026, 10, 1, 0, 0)
const DAY = 86_400_000
let seq = 0

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(planLimits).values({ plan: 'free', retentionDays: 3, updatedAt: T0 }).onConflictDoUpdate({ target: planLimits.plan, set: { retentionDays: 3 } })
  await db.insert(users).values({ id: 'g', email: 'g@contoh.id', name: 'G', plan: 'free', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values([
    { id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 },
    { id: 'pool', slug: 'pool', name: 'Pool', ownerUserId: 'g', createdAt: T0 },
    { id: 'keep', slug: 'keep', name: 'Keep', ownerUserId: 'u', createdAt: T0 },
    { id: 'm', slug: 'm', name: 'Manual', ownerUserId: 'u', createdAt: T0 },
    { id: 'now', slug: 'now', name: 'Now', ownerUserId: 'u', createdAt: T0 },
  ])
  await db.insert(storageConfigs).values([
    { workspaceId: 'w', driver: 'local', retentionDays: 7, createdAt: T0, updatedAt: T0 },
    { workspaceId: 'keep', driver: 'local', retentionDays: null, createdAt: T0, updatedAt: T0 },
    { workspaceId: 'm', driver: 'local', retentionDays: null, createdAt: T0, updatedAt: T0 },
    { workspaceId: 'now', driver: 'local', retentionDays: 0, createdAt: T0, updatedAt: T0 },
  ])
  await db.insert(channels).values(['w', 'pool', 'keep', 'm', 'now'].flatMap(ws => [0, 1].map(i => ({ id: `yt-${ws}-${i}`, workspaceId: ws, platform: 'youtube' as const, externalId: `UC-${ws}-${i}`, displayName: 'Oh Kok Bisa', createdAt: T0, updatedAt: T0 }))))
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function content(ws: string, statuses: { status: 'published' | 'scheduled' | 'failed' | 'cancelled', at: number }[], media: { cover?: boolean, thumb?: boolean } = {}) {
  const id = `c${++seq}`
  await db.insert(contents).values({ id, workspaceId: ws, title: 'Kenapa es batu bening?', source: 'manual', storageRef: 'local', videoPath: `w/${id}.mp4`, coverPath: media.cover ? `w/c/${id}.jpg` : null, thumbPath: media.thumb ? `w/t/${id}.jpg` : null, createdAt: T0 })
  await db.insert(targets).values(statuses.map((s, i) => ({ id: `${id}-t${i}`, workspaceId: ws, contentId: id, channelId: `yt-${ws}-${i}`, platform: 'youtube' as const, format: 'short' as const, scheduledAt: s.at, status: s.status, publishedAt: s.status === 'published' ? s.at : null, createdAt: T0, updatedAt: s.at })))
  return id
}
const row = async (id: string) => (await db.select().from(contents).where(eq(contents.id, id)))[0]!

describe('retensi video', () => {
  it('lama retensi dari pengaturan penyimpanan, kalau tidak ada dari paket', async () => {
    expect(await retentionDaysFor(db, 'w')).toBe(7)
    expect(await retentionDaysFor(db, 'keep')).toBeNull()
    expect(await retentionDaysFor(db, 'pool')).toBe(3)
  })

  it('hanya konten yang semua targetnya selesai dan sudah lewat masa retensi', async () => {
    const old = await content('w', [{ status: 'published', at: T0 }, { status: 'failed', at: T0 + DAY }])
    const fresh = await content('w', [{ status: 'published', at: T0 + 5 * DAY }])
    const pending = await content('w', [{ status: 'published', at: T0 }, { status: 'scheduled', at: T0 + 20 * DAY }])
    const kept = await content('keep', [{ status: 'published', at: T0 }])
    const pool = await content('pool', [{ status: 'cancelled', at: T0 }])
    const ids = (await expiredMedia(db, T0 + 9 * DAY)).map(m => m.id)
    // Finished at T0 + 1 day (the last failed target) plus 7 days, so it expires at T0 + 8 days.
    expect(ids).toContain(old)
    expect(ids).toContain(pool)
    expect(ids).not.toContain(fresh)
    expect(ids).not.toContain(pending)
    expect(ids).not.toContain(kept)
  })

  it('menghapus video, cover jadi thumbnail kalau belum ada, dan riwayat tetap', async () => {
    const withCover = await content('w', [{ status: 'published', at: T0 }], { cover: true })
    const withThumb = await content('w', [{ status: 'published', at: T0 }], { cover: true, thumb: true })
    const removed: string[] = []
    const n = await runRetention(db, async (_ws, _ref, key) => {
      removed.push(key)
    }, T0 + 30 * DAY, 100)
    expect(n).toBeGreaterThanOrEqual(2)
    expect(removed).toContain(`w/${withCover}.mp4`)
    expect(removed).not.toContain(`w/c/${withCover}.jpg`)
    expect(removed).toContain(`w/c/${withThumb}.jpg`)
    expect(await row(withCover)).toMatchObject({ videoPath: null, coverPath: null, thumbPath: `w/c/${withCover}.jpg`, mediaDeletedAt: T0 + 30 * DAY })
    expect(await row(withThumb)).toMatchObject({ videoPath: null, coverPath: null, thumbPath: `w/t/${withThumb}.jpg` })
    expect((await db.select().from(targets).where(eq(targets.contentId, withCover))).length).toBe(1)
    expect((await db.select().from(systemLogs).where(eq(systemLogs.refId, withCover)))[0]).toMatchObject({ code: 'file_deleted', dataJson: expect.stringContaining('"reason":"retention"') })
    // Not deleted twice.
    expect((await expiredMedia(db, T0 + 60 * DAY)).map(m => m.id)).not.toContain(withCover)
  })

  it('foto carousel ikut dihapus, termasuk versi Instagram', async () => {
    const id = `c${++seq}`
    const items = [{ key: `w/p/${id}-1.jpg`, width: 1080, height: 1920, bytes: 1, fit: 'crop', ig: { key: `w/p/${id}-1ig.jpg`, width: 1080, height: 1350, bytes: 1 } }, { key: `w/p/${id}-2.jpg`, width: 1080, height: 1350, bytes: 1, fit: 'original', ig: { key: `w/p/${id}-2.jpg`, width: 1080, height: 1350, bytes: 1 } }]
    await db.insert(contents).values({ id, workspaceId: 'w', kind: 'carousel', source: 'manual', storageRef: 'local', mediaJson: JSON.stringify(items), thumbPath: `w/t/${id}.jpg`, createdAt: T0 })
    await db.insert(targets).values({ id: `${id}-t0`, workspaceId: 'w', contentId: id, channelId: 'yt-w-0', platform: 'instagram', format: 'carousel', scheduledAt: T0, status: 'published', publishedAt: T0, createdAt: T0, updatedAt: T0 })
    const removed: string[] = []
    await runRetention(db, async (_ws, _ref, key) => {
      removed.push(key)
    }, T0 + 30 * DAY, 100)
    expect(removed.filter(k => k.includes(id)).sort()).toEqual([`w/p/${id}-1.jpg`, `w/p/${id}-1ig.jpg`, `w/p/${id}-2.jpg`])
    expect(await row(id)).toMatchObject({ thumbPath: `w/t/${id}.jpg`, mediaDeletedAt: T0 + 30 * DAY })
  })

  it('target gagal dari video yang sudah dihapus tidak bisa dicoba lagi', async () => {
    const id = await content('w', [{ status: 'failed', at: T0 }])
    await runRetention(db, async () => {}, T0 + 30 * DAY, 100)
    expect(await retryTarget(db, 'w', `${id}-t0`, 'u', T0 + 31 * DAY)).toMatchObject({ ok: false, status: 409, code: 'media_deleted' })
  })
})

describe('hapus file manual', () => {
  it('per postingan hanya kalau tidak ada yang menunggu, termasuk yang gagal', async () => {
    const done = await content('m', [{ status: 'published', at: T0 }])
    const failed = await content('m', [{ status: 'published', at: T0 }, { status: 'failed', at: T0 }])
    const waiting = await content('m', [{ status: 'scheduled', at: T0 + DAY }])
    expect(await deletableMedia(db, 'm', { contentId: done })).toHaveLength(1)
    expect(await deletableMedia(db, 'm', { contentId: failed })).toHaveLength(1)
    expect(await deletableMedia(db, 'm', { contentId: waiting })).toHaveLength(0)
    // Another workspace's post can't be reached.
    expect(await deletableMedia(db, 'w', { contentId: done })).toHaveLength(0)
  })

  it('hapus semua yang sudah tayang melewati postingan gagal, dan meter memisahkan menunggu dan selesai', async () => {
    await db.update(contents).set({ videoBytes: 10_000_000 }).where(eq(contents.workspaceId, 'm'))
    const before = await mediaUsage(db, 'm')
    // done is published only. failed and waiting both keep their file.
    expect(before.done).toEqual({ count: 1, bytes: 10_000_000 })
    expect(before.waiting).toEqual({ count: 2, bytes: 20_000_000 })
    const items = await deletableMedia(db, 'm', { onlyPublished: true })
    expect(items).toHaveLength(1)
    const removed: string[] = []
    const remove = async (_w: string, _r: string | null, key: string) => {
      removed.push(key)
    }
    for (const item of items) await purgeMedia(db, item, remove, T0 + DAY)
    expect(removed).toHaveLength(1)
    const after = await mediaUsage(db, 'm')
    expect(after.done).toEqual({ count: 0, bytes: 0 })
    expect(after.waiting.count).toBe(2)
  })

  it('retensi 0 menghapus file begitu semua target selesai', async () => {
    const id = await content('now', [{ status: 'published', at: T0 }])
    expect(await retentionDaysFor(db, 'now')).toBe(0)
    expect((await expiredMedia(db, T0 + 1)).map(m => m.id)).toContain(id)
  })
})
