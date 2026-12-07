// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { contents, uploads, users, workspaces } from '../../server/db/schema'
import { staleUploads } from '../../server/utils/uploads'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-uploads-clean-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)
const DAY = 86_400_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
  const row = (id: string, status: 'pending' | 'ready' | 'invalid', at: number, expiresAt = at + DAY) => ({
    id, workspaceId: 'w', createdBy: 'u', storageDriver: 'local' as const, key: `w/${id}.mp4`, filename: `${id}.mp4`, contentType: 'video/mp4', sizeBytes: 1000, mode: 'local' as const,
    status, createdAt: at, completedAt: status === 'pending' ? null : at, expiresAt,
  })
  await db.insert(uploads).values([
    row('pending-lama', 'pending', NOW - 2 * DAY),
    row('pending-baru', 'pending', NOW - 3600_000),
    row('ready-tak-dipakai', 'ready', NOW - 4 * DAY),
    row('ready-baru', 'ready', NOW - DAY / 2),
    row('ready-dipakai', 'ready', NOW - 10 * DAY),
    row('cover-dipakai', 'ready', NOW - 10 * DAY),
    row('invalid-lama', 'invalid', NOW - 2 * DAY),
  ])
  await db.insert(contents).values({ id: 'c', workspaceId: 'w', source: 'manual', videoPath: 'w/ready-dipakai.mp4', coverPath: 'w/cover-dipakai.mp4', createdAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('pembersihan upload', () => {
  it('menghapus upload kedaluwarsa, tidak dipakai lebih dari sehari, dan invalid lebih dari sehari, tapi tidak yang dipakai konten', async () => {
    const ids = (await staleUploads(db, NOW, 50)).map(r => r.id).sort()
    expect(ids).toEqual(['invalid-lama', 'pending-lama', 'ready-tak-dipakai'])
  })
})
