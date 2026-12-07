// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, jobs, targets, users, workspaces } from '../../server/db/schema'
import { runPublishing } from '../../server/publishing/engine'
import { releaseHeldTargets } from '../../server/publishing/email-hold'
import { fakeAdapter } from '../../server/publishing/fake'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-hold-')
const T0 = Date.UTC(2026, 10, 12, 3, 20)
const HOUR = 3_600_000
let seq = 0
const fake = { adapterFor: () => fakeAdapter }

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values([
    { id: 'baru', email: 'baru@contoh.id', name: 'Baru', plan: 'ce', billingAnchorAt: T0, createdAt: T0 },
    { id: 'lama', email: 'lama@contoh.id', name: 'Lama', plan: 'ce', billingAnchorAt: T0, emailVerifiedAt: T0, createdAt: T0 },
  ])
  await db.insert(workspaces).values([
    { id: 'wb', slug: 'wb', name: 'WB', ownerUserId: 'baru', createdAt: T0 },
    { id: 'wl', slug: 'wl', name: 'WL', ownerUserId: 'lama', createdAt: T0 },
  ])
  await db.insert(channels).values([
    { id: 'cb', workspaceId: 'wb', platform: 'youtube', externalId: 'UCB', displayName: 'B', createdAt: T0, updatedAt: T0 },
    { id: 'cl', workspaceId: 'wl', platform: 'youtube', externalId: 'UCL', displayName: 'L', createdAt: T0, updatedAt: T0 },
  ])
})
beforeEach(async () => {
  await db.delete(contents)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function schedule(workspaceId: string, channelId: string, at: number) {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId, caption: 'x', source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `t${n}`, workspaceId, contentId: `c${n}`, channelId, platform: 'youtube', format: 'short', scheduledAt: at, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `j${n}`, targetId: `t${n}`, runAt: at, state: 'queued', attempt: 1, createdAt: T0 })
  return `t${n}`
}
const target = async (id: string) => (await db.select().from(targets).where(eq(targets.id, id)))[0]!

describe('postingan menunggu email terverifikasi', () => {
  it('pemilik belum verifikasi: ditahan, yang sudah verifikasi tetap terbit', async () => {
    const held = await schedule('wb', 'cb', T0)
    const sent = await schedule('wl', 'cl', T0)
    const res = await runPublishing(db, { ...fake, now: T0, holdUnverified: true })
    expect(res).toMatchObject({ held: 1, published: 1 })
    expect((await target(held)).status).toBe('blocked_unverified')
    expect((await target(sent)).status).toBe('published')
    const [job] = await db.select().from(jobs).where(eq(jobs.targetId, held))
    expect(job!.state).toBe('cancelled')
  })

  it('tanpa provider email tidak ada yang ditahan', async () => {
    const id = await schedule('wb', 'cb', T0)
    const res = await runPublishing(db, { ...fake, now: T0 })
    expect(res.held).toBe(0)
    expect((await target(id)).status).toBe('published')
  })

  it('setelah verifikasi: yang lewat pindah ke jam berikutnya, yang belum tetap jamnya', async () => {
    const past = await schedule('wb', 'cb', T0)
    const future = await schedule('wb', 'cb', T0 + 5 * HOUR)
    await runPublishing(db, { ...fake, now: T0, holdUnverified: true })
    await db.update(targets).set({ status: 'blocked_unverified' }).where(eq(targets.id, future))
    const now = T0 + 2 * HOUR
    expect(await releaseHeldTargets(db, 'baru', now)).toBe(2)
    const nextHour = Math.ceil(now / HOUR) * HOUR
    expect(await target(past)).toMatchObject({ status: 'scheduled', scheduledAt: nextHour })
    expect(await target(future)).toMatchObject({ status: 'scheduled', scheduledAt: T0 + 5 * HOUR })
    const queued = await db.select().from(jobs).where(eq(jobs.state, 'queued'))
    expect(queued.map(j => j.targetId).sort()).toEqual([past, future].sort())
  })
})
