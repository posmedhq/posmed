// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, jobs, notifications, targetEvents, targets, users, workspaces } from '../../server/db/schema'
import { runPublishing } from '../../server/publishing/engine'
import { MANUAL_EXPIRE_MS, sweepManual } from '../../server/publishing/manual'
import { confirmManual, retryTarget } from '../../server/publishing/targets'
import type { PublishAdapter } from '../../server/publishing/types'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-manual-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const HOUR = 60 * 60_000

// Fake inbox adapter: the video goes straight to the inbox, the checkpoint stores publish_id like the TikTok adapter.
const inbox: PublishAdapter = {
  async step(ctx) {
    await ctx.saveCheckpoint({ publishId: `pub-${ctx.target.id}`, username: 'akun' })
    return { kind: 'awaiting_manual', caption: 'Caption siap salin #a' }
  },
}

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values({ id: 'tt', workspaceId: 'w', platform: 'tiktok', externalId: 'o1', displayName: 'TT', handle: 'akun', createdAt: T0, updatedAt: T0 })
})
beforeEach(async () => {
  await db.delete(contents)
  await db.delete(notifications)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

let seq = 0
// One TikTok target sent to the inbox at T0.
async function sendToInbox() {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId: 'w', title: 'Video', text: 'Teks', source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `t${n}`, workspaceId: 'w', contentId: `c${n}`, channelId: 'tt', platform: 'tiktok', format: 'short', scheduledAt: T0, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `j${n}`, targetId: `t${n}`, runAt: T0, state: 'queued', attempt: 1, createdAt: T0 })
  await runPublishing(db, { adapterFor: () => inbox, now: T0 })
  return `t${n}`
}
const target = async (id: string) => (await db.select().from(targets).where(eq(targets.id, id)))[0]!
const notifs = async (id: string) => (await db.select().from(notifications).where(eq(notifications.targetId, id))).map(n => ({ event: n.event, data: JSON.parse(n.dataJson!) }))

describe('TikTok inbox menunggu tap Post', () => {
  it('notifikasi pertama membawa caption dan batas waktu, pengingat di jam 6 dan 20 masing-masing sekali', async () => {
    const id = await sendToInbox()
    expect(await target(id)).toMatchObject({ status: 'awaiting_manual' })
    expect(await notifs(id)).toEqual([{ event: 'awaiting_manual', data: expect.objectContaining({ caption: 'Caption siap salin #a', expiresAt: T0 + MANUAL_EXPIRE_MS }) }])

    expect(await sweepManual(db, { now: T0 + 5 * HOUR })).toMatchObject({ reminded: 0 })
    expect(await sweepManual(db, { now: T0 + 6 * HOUR })).toMatchObject({ reminded: 1 })
    expect(await sweepManual(db, { now: T0 + 7 * HOUR })).toMatchObject({ reminded: 0 })
    expect(await sweepManual(db, { now: T0 + 20 * HOUR })).toMatchObject({ reminded: 1 })
    expect(await sweepManual(db, { now: T0 + 23 * HOUR })).toMatchObject({ reminded: 0 })
    const sent = await notifs(id)
    expect(sent.map(n => n.data.reminder)).toEqual([undefined, 1, 2])
    expect(sent[2]!.data).toMatchObject({ caption: 'Teks', expiresAt: T0 + MANUAL_EXPIRE_MS })
  })

  it('tick yang sempat berhenti lama hanya mengirim satu pengingat', async () => {
    const id = await sendToInbox()
    await sweepManual(db, { now: T0 + 21 * HOUR })
    expect((await notifs(id)).map(n => n.data.reminder)).toEqual([undefined, 2])
    expect(await sweepManual(db, { now: T0 + 22 * HOUR })).toMatchObject({ reminded: 0 })
  })

  it('lewat 24 jam menjadi expired dengan notifikasi gagal, lalu bisa dikirim ulang dengan job baru tanpa checkpoint lama', async () => {
    const id = await sendToInbox()
    expect(await sweepManual(db, { now: T0 + 24 * HOUR })).toMatchObject({ expired: 1 })
    expect(await target(id)).toMatchObject({ status: 'expired', lastErrorCode: 'manual_expired' })
    expect((await notifs(id)).at(-1)).toMatchObject({ event: 'failed', data: { errorCode: 'manual_expired' } })
    const res = await retryTarget(db, 'w', id, 'u', T0 + 25 * HOUR)
    expect(res).toMatchObject({ ok: true, target: { status: 'scheduled' } })
    const queued = (await db.select().from(jobs).where(eq(jobs.targetId, id))).filter(j => j.state === 'queued')
    expect(queued).toHaveLength(1)
    expect(queued[0]!.checkpointJson).toBeNull()
  })

  it('ditandai sudah diposting: terbit tanpa tautan, tidak ada pengingat lagi', async () => {
    const id = await sendToInbox()
    const at = T0 + 2 * HOUR
    expect(await confirmManual(db, 'w', id, 'u', at)).toMatchObject({ ok: true, target: { status: 'published' } })
    expect(await target(id)).toMatchObject({ status: 'published', publishedAt: at, manualConfirmedAt: at, platformPostUrl: null })
    expect(await sweepManual(db, { now: T0 + 6 * HOUR })).toEqual({ reminded: 0, expired: 0, confirmed: 0 })
    expect(await confirmManual(db, 'w', id, 'u', at)).toMatchObject({ ok: false, code: 'invalid_transition' })
  })

  it('kalau TikTok melaporkan sudah diposting, target terbit otomatis dengan tautan, dicek tiap 15 menit', async () => {
    const id = await sendToInbox()
    const calls: string[] = []
    const check = async (_t: unknown, publishId: string, username: string | null) => {
      calls.push(publishId)
      return calls.length < 2 ? null : { postId: '7300000000000000001', postUrl: `https://www.tiktok.com/@${username}/video/7300000000000000001` }
    }
    await sweepManual(db, { now: T0 + 14 * 60_000, check })
    expect(calls).toEqual([])
    await sweepManual(db, { now: T0 + 15 * 60_000, check })
    expect(calls).toEqual([`pub-${id}`])
    expect(await sweepManual(db, { now: T0 + 30 * 60_000, check })).toMatchObject({ confirmed: 1 })
    expect(await target(id)).toMatchObject({ status: 'published', platformPostId: '7300000000000000001', platformPostUrl: 'https://www.tiktok.com/@akun/video/7300000000000000001' })
    expect((await notifs(id)).at(-1)).toMatchObject({ event: 'published' })
    const events = await db.select().from(targetEvents).where(eq(targetEvents.targetId, id))
    expect(JSON.parse(events.at(-1)!.toJson!)).toMatchObject({ status: 'published' })
  })
})
