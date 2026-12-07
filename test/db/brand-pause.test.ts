// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { brands, channels, contents, jobs, targets, users, workspaces } from '../../server/db/schema'
import { pauseBrand, pausedBrands, resumeBrand, resumePlan, resumeShiftDays } from '../../server/publishing/brand-pause'
import { runPublishing } from '../../server/publishing/engine'
import { fakeAdapter } from '../../server/publishing/fake'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-pause-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const HOUR = 3_600_000
const DAY = 24 * HOUR
let seq = 0
const fake = { adapterFor: () => fakeAdapter }

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'Oh Kok Bisa', createdAt: T0, updatedAt: T0 })
  await db.insert(brands).values([
    { id: 'b1', workspaceId: 'w', slug: 'ohkokbisa', name: 'Oh Kok Bisa', timezone: 'Asia/Jakarta', createdAt: T0, updatedAt: T0 },
    { id: 'b2', workspaceId: 'w', slug: 'lain', name: 'Lain', timezone: 'Asia/Jakarta', createdAt: T0, updatedAt: T0 },
  ])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function schedule(brandId: string, at: number) {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId: 'w', brandId, title: 'Kenapa es batu bening?', source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `t${n}`, workspaceId: 'w', contentId: `c${n}`, channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: at, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `j${n}`, targetId: `t${n}`, runAt: at, state: 'queued', attempt: 1, createdAt: T0 })
  return `t${n}`
}
const target = async (id: string) => (await db.select().from(targets).where(eq(targets.id, id)))[0]!

describe('jeda brand', () => {
  it('hari geser cukup untuk mengembalikan target paling awal ke masa depan', () => {
    expect(resumeShiftDays(undefined, T0)).toBe(0)
    expect(resumeShiftDays(T0 + HOUR, T0)).toBe(0)
    expect(resumeShiftDays(T0 - HOUR, T0)).toBe(1)
    expect(resumeShiftDays(T0 - DAY, T0)).toBe(1)
    expect(resumeShiftDays(T0 - DAY - 1, T0)).toBe(2)
  })

  it('worker melewati target terjadwal brand yang dijeda, brand lain tetap jalan', async () => {
    const held = await schedule('b1', T0)
    const other = await schedule('b2', T0)
    expect(await pauseBrand(db, 'w', 'b1', T0 - HOUR)).toMatchObject({ ok: true, pausedAt: T0 - HOUR, held: 1 })
    // Pausing again doesn't change when the pause started.
    expect(await pauseBrand(db, 'w', 'b1', T0)).toMatchObject({ ok: true, pausedAt: T0 - HOUR })
    await runPublishing(db, { ...fake, now: T0 + 60_000 })
    expect((await target(held)).status).toBe('scheduled')
    expect((await target(other)).status).not.toBe('scheduled')
    expect(await pausedBrands(db, 'w')).toMatchObject([{ id: 'b1', held: 1 }])
  })

  it('dilanjutkan menggeser semua target brand dengan hari bulat yang sama, lalu worker mengirimnya', async () => {
    const later = await schedule('b1', T0 + 3 * DAY + 5 * HOUR)
    const now = T0 + 2 * DAY + HOUR
    // The earliest target (T0) is overdue by 2 days 1 hour, so everything shifts by 3 days.
    expect(await resumePlan(db, 'w', 'b1', now)).toEqual({ days: 3, count: 2 })
    expect(await resumeBrand(db, 'w', 'b1', 'u', now)).toMatchObject({ ok: true, days: 3, shifted: 2, skipped: [] })
    const first = `t${seq - 2}`
    expect((await target(first)).scheduledAt).toBe(T0 + 3 * DAY)
    expect((await target(later)).scheduledAt).toBe(T0 + 6 * DAY + 5 * HOUR)
    expect((await db.select().from(brands).where(eq(brands.id, 'b1')))[0]!.pausedAt).toBeNull()
    await runPublishing(db, { ...fake, now: T0 + 3 * DAY })
    expect((await target(first)).status).not.toBe('scheduled')
  })

  it('tidak ada yang terlewat berarti jadwal tetap, dan brand tim lain tidak bisa dijeda', async () => {
    const id = await schedule('b2', T0 + 10 * DAY)
    await pauseBrand(db, 'w', 'b2', T0 + 4 * DAY)
    expect(await resumeBrand(db, 'w', 'b2', 'u', T0 + 5 * DAY)).toMatchObject({ ok: true, days: 0, shifted: 0 })
    expect((await target(id)).scheduledAt).toBe(T0 + 10 * DAY)
    expect(await pauseBrand(db, 'w2', 'b2', T0)).toMatchObject({ ok: false, status: 404 })
  })

  it('akun pemilik yang ditangguhkan tidak menerbitkan apa pun sampai dipulihkan', async () => {
    const id = await schedule('b2', T0 + 20 * DAY)
    await db.update(users).set({ suspendedAt: T0 }).where(eq(users.id, 'u'))
    await runPublishing(db, { ...fake, now: T0 + 20 * DAY + 60_000 })
    expect((await target(id)).status).toBe('scheduled')
    await db.update(users).set({ suspendedAt: null }).where(eq(users.id, 'u'))
    await runPublishing(db, { ...fake, now: T0 + 20 * DAY + 120_000 })
    expect((await target(id)).status).not.toBe('scheduled')
  })
})
