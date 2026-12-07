// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { channels, contents, jobs, platformCredentials, systemLogs, systemSettings, targets, users, workspaces } from '../../server/db/schema'
import { loadSystemStatus } from '../../server/publishing/system-status'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-status-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)
const MIN = 60_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
  await db.insert(platformCredentials).values([
    { id: 'g', workspaceId: 'w', platform: 'google', clientId: 'g', clientSecretEnc: 'x', status: 'ok', createdAt: NOW, updatedAt: NOW },
    { id: 't', workspaceId: 'w', platform: 'tiktok', clientId: 't', clientSecretEnc: 'x', status: 'ok', createdAt: NOW, updatedAt: NOW },
    { id: 'i', workspaceId: 'w', platform: 'instagram', clientId: 'i', clientSecretEnc: 'x', status: 'ok', createdAt: NOW, updatedAt: NOW },
  ])
  await db.insert(channels).values([
    { id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'Y', displayName: 'Oh Kok Bisa', status: 'active', createdAt: NOW, updatedAt: NOW },
    { id: 'tt', workspaceId: 'w', platform: 'tiktok', externalId: 'T', displayName: 'Oh Kok Bisa', status: 'reauth_required', createdAt: NOW, updatedAt: NOW },
    { id: 'ig', workspaceId: 'w', platform: 'instagram', externalId: 'I', displayName: 'Oh Kok Bisa', status: 'active', createdAt: NOW, updatedAt: NOW },
  ])
  await db.insert(systemLogs).values([
    { id: 'l1', workspaceId: 'w', source: 'platform', level: 'info', code: 'publish_ok', dataJson: JSON.stringify({ platform: 'youtube' }), createdAt: NOW - 60 * MIN },
    { id: 'l2', workspaceId: 'w', source: 'platform', level: 'error', code: 'publish_failed', dataJson: JSON.stringify({ platform: 'instagram', error: 'Video terlalu panjang' }), createdAt: NOW - 30 * MIN },
  ])
  await db.insert(contents).values({ id: 'c', workspaceId: 'w', source: 'manual', createdAt: NOW })
  await db.insert(targets).values([
    { id: 'a', workspaceId: 'w', contentId: 'c', channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: NOW, status: 'scheduled', createdAt: NOW, updatedAt: NOW },
    { id: 'b', workspaceId: 'w', contentId: 'c', channelId: 'ig', platform: 'instagram', format: 'reels', scheduledAt: NOW, status: 'scheduled', createdAt: NOW, updatedAt: NOW },
  ])
  await db.insert(jobs).values([
    { id: 'j1', targetId: 'a', runAt: NOW - 20 * MIN, state: 'queued', attempt: 1, createdAt: NOW },
    { id: 'j2', targetId: 'b', runAt: NOW + 60 * MIN, state: 'queued', attempt: 1, createdAt: NOW },
  ])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('status sistem', () => {
  it('penjadwal belum pernah jalan, antrean terlambat, platform dan penyimpanan', async () => {
    const s = await loadSystemStatus(db, 'w', NOW)
    const by = Object.fromEntries(s.components.map(c => [c.key, c]))
    expect(by.scheduler).toMatchObject({ tone: 'bad', note: 'never' })
    expect(s.queue).toEqual({ running: 0, waiting: 1, late: 1 })
    expect(by.storage).toMatchObject({ tone: 'bad', note: 'notSet' })
    expect(by.youtube).toMatchObject({ tone: 'ok', note: 'lastOk', checkedAt: NOW - 60 * MIN })
    expect(by.tiktok).toMatchObject({ tone: 'bad', note: 'reauth', params: { n: 1 } })
    expect(by.instagram).toMatchObject({ tone: 'warn', note: 'lastFailed', params: { error: 'Video terlalu panjang' } })
    expect(by.facebook).toMatchObject({ tone: 'off', note: 'notSet' })
    expect(by.telegram).toMatchObject({ tone: 'off' })
    expect(s.overall).toBe('bad')
  })

  it('penjadwal jalan semenit lalu normal, berhenti setelah 3 menit', async () => {
    await db.insert(systemSettings).values({ key: 'scheduler.last_run_at', valueJson: JSON.stringify(NOW - MIN), updatedBy: 'scheduler', updatedAt: NOW })
    expect((await loadSystemStatus(db, 'w', NOW)).components[0]).toMatchObject({ key: 'scheduler', tone: 'ok' })
    expect((await loadSystemStatus(db, 'w', NOW + 5 * MIN)).components[0]).toMatchObject({ key: 'scheduler', tone: 'bad', note: 'stopped' })
  })
})
