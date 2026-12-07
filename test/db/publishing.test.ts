// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { asc, eq } from 'drizzle-orm'
import { channels, contents, jobs, targetEvents, targets, users, workspaces } from '../../server/db/schema'
import { runPublishing, STALE_LOCK_MS } from '../../server/publishing/engine'
import { fakeAdapter } from '../../server/publishing/fake'
import { PublishError, type PublishAdapter } from '../../server/publishing/types'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-pub-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const MIN = 60_000
let seq = 0

const fake = { adapterFor: () => fakeAdapter }

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values([
    { id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI', createdAt: T0, updatedAt: T0 },
    { id: 'yt-mati', workspaceId: 'w', platform: 'youtube', externalId: 'UC2', displayName: 'Mati', status: 'reauth_required', createdAt: T0, updatedAt: T0 },
  ])
})
beforeEach(async () => {
  await db.delete(contents)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

// One content item with one scheduled target and its first job.
async function schedule(caption: string, at = T0, channelId = 'yt') {
  const n = ++seq
  const contentId = `c${n}`
  const targetId = `t${n}`
  await db.insert(contents).values({ id: contentId, workspaceId: 'w', caption, source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: targetId, workspaceId: 'w', contentId, channelId, platform: 'youtube', format: 'short', scheduledAt: at, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `j${n}`, targetId, runAt: at, state: 'queued', attempt: 1, createdAt: T0 })
  return targetId
}
const target = async (id: string) => (await db.select().from(targets).where(eq(targets.id, id)))[0]!
const jobsOf = async (id: string) => db.select().from(jobs).where(eq(jobs.targetId, id)).orderBy(asc(jobs.attempt))

describe('scheduler pengirim', () => {
  it('hanya job yang sudah jatuh tempo yang dikerjakan', async () => {
    const now = await schedule('biasa', T0)
    const later = await schedule('nanti', T0 + 10 * MIN)
    const res = await runPublishing(db, { ...fake, now: T0 })
    expect(res).toMatchObject({ claimed: 1, published: 1 })
    expect(await target(now)).toMatchObject({ status: 'published', platformPostId: `fake-${now}`, attempts: 1, publishedAt: T0 })
    expect((await target(later)).status).toBe('scheduled')
    const events = await db.select().from(targetEvents).where(eq(targetEvents.targetId, now))
    expect(events.map(e => JSON.parse(e.toJson!).status)).toEqual(['publishing', 'published'])
  })

  it('dua tick bersamaan tidak mengirim dua kali', async () => {
    const ids = await Promise.all(Array.from({ length: 5 }, () => schedule('serentak')))
    let calls = 0
    const counting: PublishAdapter = { step: async (ctx) => {
      calls++
      return fakeAdapter.step(ctx)
    } }
    const [a, b] = await Promise.all([
      runPublishing(db, { adapterFor: () => counting, now: T0, workerId: 'A' }),
      runPublishing(db, { adapterFor: () => counting, now: T0, workerId: 'B' }),
    ])
    expect(calls).toBe(5)
    expect(a.claimed + b.claimed).toBe(5)
    for (const id of ids) expect((await target(id)).status).toBe('published')
  })

  it('gagal sementara dicoba ulang setelah 1 lalu 5 menit, berhasil di percobaan ketiga', async () => {
    const id = await schedule('#gagalsementara')
    expect(await runPublishing(db, { ...fake, now: T0 })).toMatchObject({ retried: 1 })
    expect(await target(id)).toMatchObject({ status: 'publishing', lastErrorCode: 'fake_unavailable' })
    expect((await jobsOf(id)).map(j => [j.attempt, j.state, j.runAt])).toEqual([[1, 'failed', T0], [2, 'queued', T0 + MIN]])

    expect(await runPublishing(db, { ...fake, now: T0 + 30_000 })).toMatchObject({ claimed: 0 })
    expect(await runPublishing(db, { ...fake, now: T0 + MIN })).toMatchObject({ retried: 1 })
    expect((await jobsOf(id)).at(-1)).toMatchObject({ attempt: 3, runAt: T0 + MIN + 5 * MIN })
    expect(await runPublishing(db, { ...fake, now: T0 + 6 * MIN })).toMatchObject({ published: 1 })
    expect(await target(id)).toMatchObject({ status: 'published', attempts: 3, lastErrorCode: null })
  })

  it('gagal permanen langsung berhenti tanpa percobaan ulang', async () => {
    const id = await schedule('Video ini #gagal')
    expect(await runPublishing(db, { ...fake, now: T0 })).toMatchObject({ failed: 1, retried: 0 })
    expect(await target(id)).toMatchObject({ status: 'failed', lastErrorCode: 'fake_rejected' })
    expect(await jobsOf(id)).toHaveLength(1)
  })

  it('percobaan habis setelah empat kali, lalu gagal', async () => {
    const id = await schedule('selalu gagal sementara')
    const flaky = { adapterFor: () => ({ step: async () => {
      throw new PublishError('timeout', 'Server platform lambat.', false)
    } }) }
    let now = T0
    for (const wait of [0, MIN, 5 * MIN, 15 * MIN]) {
      now += wait
      await runPublishing(db, { ...flaky, now })
    }
    expect(await target(id)).toMatchObject({ status: 'failed', attempts: 4, lastErrorCode: 'timeout' })
    expect((await jobsOf(id)).map(j => j.state)).toEqual(['failed', 'failed', 'failed', 'failed'])
  })

  it('langkah lambat dilanjutkan di tick berikutnya dengan checkpoint', async () => {
    const id = await schedule('#lambat')
    expect(await runPublishing(db, { ...fake, now: T0 })).toMatchObject({ continued: 1 })
    expect((await jobsOf(id))[0]).toMatchObject({ state: 'queued', checkpointJson: '{"step":1}', runAt: T0 + MIN, attempt: 1 })
    await runPublishing(db, { ...fake, now: T0 + MIN })
    expect(await runPublishing(db, { ...fake, now: T0 + 2 * MIN })).toMatchObject({ published: 1 })
    expect(await jobsOf(id)).toHaveLength(1)
  })

  it('job yang ditinggal worker mati dikembalikan ke antrean lalu dikerjakan', async () => {
    const id = await schedule('macet')
    await db.update(jobs).set({ state: 'running', lockedAt: T0, lockedBy: 'mati' }).where(eq(jobs.targetId, id))
    expect(await runPublishing(db, { ...fake, now: T0 + 5 * MIN })).toMatchObject({ recovered: 0, claimed: 0 })
    expect(await runPublishing(db, { ...fake, now: T0 + STALE_LOCK_MS + MIN })).toMatchObject({ recovered: 1, published: 1 })
  })

  it('target yang dibatalkan tidak dikirim', async () => {
    const id = await schedule('batal')
    await db.update(targets).set({ status: 'cancelled' }).where(eq(targets.id, id))
    expect(await runPublishing(db, { ...fake, now: T0 })).toMatchObject({ skipped: 1, published: 0 })
    expect((await jobsOf(id))[0]!.state).toBe('cancelled')
  })

  it('akun yang perlu dihubungkan ulang dan platform tanpa adapter langsung gagal dengan alasan jelas', async () => {
    const reauth = await schedule('akun mati', T0, 'yt-mati')
    const noAdapter = await schedule('tanpa adapter')
    await runPublishing(db, { adapterFor: p => (p === 'youtube' ? null : fakeAdapter), now: T0 })
    expect((await target(reauth)).lastErrorCode).toBe('channel_reauth_required')
    expect(await target(noAdapter)).toMatchObject({ status: 'failed', lastErrorCode: 'adapter_unavailable' })
  })
})
