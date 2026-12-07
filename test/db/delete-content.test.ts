// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, jobs, notifications, targetEvents, targets, users, workspaces } from '../../server/db/schema'
import { deleteContent } from '../../server/publishing/delete-content'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-delcontent-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values([{ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 }, { id: 'w2', slug: 'w2', name: 'W2', ownerUserId: 'u', createdAt: T0 }])
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'Oh Kok Bisa', createdAt: T0, updatedAt: T0 })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function content(id: string, status: 'scheduled' | 'publishing' | 'published') {
  await db.insert(contents).values({ id, workspaceId: 'w', title: 'Kenapa es batu bening?', source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `${id}-t`, workspaceId: 'w', contentId: id, channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: T0, status, createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `${id}-j`, targetId: `${id}-t`, runAt: T0, state: 'queued', attempt: 1, createdAt: T0 })
  await db.insert(targetEvents).values({ id: `${id}-e`, workspaceId: 'w', targetId: `${id}-t`, event: 'created', source: 'manual', createdAt: T0 })
  await db.insert(notifications).values({ id: `${id}-n`, workspaceId: 'w', event: 'published', contentId: id, targetId: `${id}-t`, dataJson: '{}', createdAt: T0 })
}

describe('hapus konten', () => {
  it('konten, target, job, dan event terhapus, notifikasi tetap tanpa tautan', async () => {
    await content('c1', 'scheduled')
    expect(await deleteContent(db, 'w', 'c1')).toEqual({ ok: true })
    expect(await db.select().from(contents).where(eq(contents.id, 'c1'))).toEqual([])
    expect(await db.select().from(targets).where(eq(targets.contentId, 'c1'))).toEqual([])
    expect(await db.select().from(jobs).where(eq(jobs.id, 'c1-j'))).toEqual([])
    expect(await db.select().from(targetEvents).where(eq(targetEvents.id, 'c1-e'))).toEqual([])
    expect((await db.select().from(notifications).where(eq(notifications.id, 'c1-n')))[0]).toMatchObject({ contentId: null, targetId: null })
  })

  it('target yang sedang dikirim menolak penghapusan, tim lain tidak bisa menghapus', async () => {
    await content('c2', 'publishing')
    expect(await deleteContent(db, 'w', 'c2')).toEqual({ ok: false, status: 409, code: 'content_publishing' })
    await content('c3', 'published')
    expect(await deleteContent(db, 'w2', 'c3')).toEqual({ ok: false, status: 404, code: 'not_found' })
    expect(await deleteContent(db, 'w', 'c3')).toEqual({ ok: true })
  })

  it('file video, cover, dan foto ikut dihapus langsung, tapi tidak kalau penghapusan ditolak', async () => {
    await content('c4', 'scheduled')
    await db.update(contents).set({ storageRef: 'local', videoPath: 'w/c4.mp4', coverPath: 'w/c4.jpg', mediaJson: JSON.stringify([{ key: 'w/p1.jpg', width: 1080, height: 1350, bytes: 1, fit: 'original', ig: { key: 'w/p1-ig.jpg', width: 1080, height: 1350, bytes: 1 } }]) }).where(eq(contents.id, 'c4'))
    const removed: string[] = []
    const remove = async (_w: string, _r: string | null, key: string) => {
      removed.push(key)
    }
    expect(await deleteContent(db, 'w', 'c4', remove)).toEqual({ ok: true })
    expect(removed.sort()).toEqual(['w/c4.jpg', 'w/c4.mp4', 'w/p1-ig.jpg', 'w/p1.jpg'])
    await content('c5', 'publishing')
    await db.update(contents).set({ videoPath: 'w/c5.mp4' }).where(eq(contents.id, 'c5'))
    removed.length = 0
    expect(await deleteContent(db, 'w', 'c5', remove)).toMatchObject({ ok: false })
    expect(removed).toEqual([])
  })
})
