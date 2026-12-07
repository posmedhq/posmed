// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { rateLimits, sessions, systemSettings, users, workspaceInvites, workspaces } from '../../server/db/schema'
import { runScheduler } from '../../server/utils/scheduler'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-sched-')
const DAY = 86_400_000
const now = Date.UTC(2026, 10, 6)

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: now, createdAt: now })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: now })
  await db.insert(rateLimits).values([{ key: 'lama', count: 3, resetAt: now - 1 }, { key: 'aktif', count: 3, resetAt: now + 60_000 }])
  await db.insert(sessions).values([
    { idHash: 'aktif', userId: 'u', createdAt: now, lastSeenAt: now, expiresAt: now + DAY },
    { idHash: 'baru-lewat', userId: 'u', createdAt: now - 2 * DAY, lastSeenAt: now - 2 * DAY, expiresAt: now - DAY },
    { idHash: 'lama-lewat', userId: 'u', createdAt: now - 60 * DAY, lastSeenAt: now - 60 * DAY, expiresAt: now - 40 * DAY },
    { idHash: 'lama-dicabut', userId: 'u', createdAt: now - 60 * DAY, lastSeenAt: now - 60 * DAY, expiresAt: now + DAY, revokedAt: now - 31 * DAY },
  ])
  await db.insert(workspaceInvites).values([
    { id: 'i1', workspaceId: 'w', email: 'a@contoh.id', role: 'editor', tokenHash: 'h1', expiresAt: now - 31 * DAY, createdBy: 'u', createdAt: now - 38 * DAY },
    { id: 'i2', workspaceId: 'w', email: 'b@contoh.id', role: 'editor', tokenHash: 'h2', expiresAt: now + DAY, createdBy: 'u', createdAt: now },
  ])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('runScheduler', () => {
  it('membersihkan data kedaluwarsa dan menyimpan yang masih perlu', async () => {
    expect(await runScheduler(db, now)).toEqual({ rateLimits: 1, sessions: 2, invites: 1 })
    expect((await db.select().from(rateLimits)).map(r => r.key)).toEqual(['aktif'])
    expect((await db.select().from(sessions)).map(s => s.idHash).sort()).toEqual(['aktif', 'baru-lewat'])
    expect((await db.select().from(workspaceInvites)).map(i => i.id)).toEqual(['i2'])
  })

  it('mencatat waktu jalan terakhir', async () => {
    await runScheduler(db, now + 60_000)
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'scheduler.last_run_at'))
    expect(JSON.parse(row!.valueJson!)).toBe(now + 60_000)
  })
})
