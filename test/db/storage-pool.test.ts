// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { contents, notifications, planLimits, uploads, users, workspaces } from '../../server/db/schema'
import { isPoolRef, notifyStorageStep, poolLimits, pooledBytes, pooledBytesByRef, poolProblem } from '../../server/utils/storage-pool'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-pool-')
const T = Date.UTC(2026, 10, 12)
const MB = 1024 * 1024

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(planLimits).values({ plan: 'free', maxVideoMb: 100, storageMb: 500, updatedAt: T })
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'free', billingAnchorAt: T, createdAt: T })
  await db.insert(workspaces).values([
    { id: 'w1', slug: 'w1', name: 'W1', ownerUserId: 'u', createdAt: T },
    { id: 'w2', slug: 'w2', name: 'W2', ownerUserId: 'u', createdAt: T },
  ])
  const up = (id: string, workspaceId: string, ref: string, mb: number) => ({ id, workspaceId, createdBy: 'u', storageDriver: ref, key: `w/${workspaceId}/v/${id}.mp4`, filename: 'v.mp4', contentType: 'video/mp4', sizeBytes: mb * MB, mode: 'single' as const, status: 'ready' as const, createdAt: T, expiresAt: T })
  await db.insert(uploads).values([
    up('a', 'w1', 'pool:b1', 40),
    up('b', 'w2', 'pool:b1', 60),
    // Own bucket, never counted toward the pool.
    up('c', 'w1', 'r2', 300),
    // Pooled, but its post's media was already deleted by retention.
    up('d', 'w2', 'pool:b1', 90),
  ])
  await db.insert(contents).values({ id: 'k', workspaceId: 'w2', caption: 'x', source: 'manual', videoPath: 'w/w2/v/d.mp4', storageRef: 'pool:b1', mediaDeletedAt: T, createdAt: T })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('pool penyimpanan', () => {
  it('ref pool dikenali', () => {
    expect(isPoolRef('pool:b1')).toBe(true)
    expect(isPoolRef('r2')).toBe(false)
    expect(isPoolRef(null)).toBe(false)
  })

  it('pemakaian per pemilik lintas tim, hanya file pool yang belum dihapus', async () => {
    expect(await pooledBytes(db, 'u')).toBe(100 * MB)
    expect([...await pooledBytesByRef(db)]).toEqual([['pool:b1', 100 * MB]])
    expect(await poolLimits(db, 'w1')).toMatchObject({ ownerId: 'u', maxVideoMb: 100, storageMb: 500 })
  })

  it('aturan ukuran video, ruang paket, dan sisa bucket', () => {
    const base = { kind: 'video' as const, maxVideoMb: 100, storageMb: 500, usedBytes: 450 * MB, room: null }
    expect(poolProblem({ ...base, bytes: 120 * MB })).toEqual({ code: 'video_over_plan', maxMb: 100 })
    expect(poolProblem({ ...base, bytes: 60 * MB })).toEqual({ code: 'storage_over_plan', storageMb: 500 })
    expect(poolProblem({ ...base, bytes: 40 * MB, room: 10 * MB })).toEqual({ code: 'pool_full' })
    expect(poolProblem({ ...base, bytes: 40 * MB, room: 100 * MB })).toBeNull()
    // Covers and photos skip the video size check but still count toward space.
    expect(poolProblem({ ...base, kind: 'image', bytes: 2 * MB, maxVideoMb: 1 })).toBeNull()
  })

  it('memberi tahu sekali saat upload melewati 80% dan saat penuh', async () => {
    const add = async (id: string, mb: number) => {
      await db.insert(uploads).values({ id, workspaceId: 'w1', createdBy: 'u', storageDriver: 'pool:b1', key: `w/w1/v/${id}.mp4`, filename: 'v.mp4', contentType: 'video/mp4', sizeBytes: mb * MB, mode: 'single', status: 'ready', createdAt: T, expiresAt: T })
      await notifyStorageStep(db, 'w1', 'pool:b1', mb * MB, T)
    }
    const sent = async () => (await db.select().from(notifications)).filter(n => n.event === 'storage_full').map(n => JSON.parse(n.dataJson).pct)
    await add('s1', 250) // 350 of 500 MB, under 80%
    expect(await sent()).toEqual([])
    await add('s2', 60) // 410, crosses 80%
    expect(await sent()).toEqual([80])
    await add('s3', 10) // 420, still between steps
    expect(await sent()).toEqual([80])
    await add('s4', 90) // 510, full
    expect(await sent()).toEqual([80, 100])
    // Own bucket uploads never notify.
    await notifyStorageStep(db, 'w1', 'r2', 500 * MB, T)
    expect(await sent()).toEqual([80, 100])
  })
})
