// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, channelTokens, contents, notifications, targets, users, workspaces } from '../../server/db/schema'
import { reauthDeadline, reauthStage, remindReauth } from '../../server/publishing/reauth-deadline'
import { telegramText } from '../../server/notifications/telegram'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-reauth-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)
const DAY = 86_400_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('tenggat hubungkan ulang', () => {
  it('per platform', () => {
    expect(reauthDeadline('tiktok', { expiresAt: NOW + DAY, refreshTokenEnc: 'x', extraJson: JSON.stringify({ refreshExpiresAt: NOW + 300 * DAY }) })).toBe(NOW + 300 * DAY)
    // YouTube without a refresh token limit from Google has no deadline.
    expect(reauthDeadline('youtube', { expiresAt: NOW + 3600_000, refreshTokenEnc: 'x', extraJson: null })).toBeNull()
    // The Page token has no expiry date, but Meta data access still has a deadline.
    expect(reauthDeadline('facebook', { expiresAt: null, refreshTokenEnc: null, extraJson: JSON.stringify({ dataAccessExpiresAt: NOW + 80 * DAY }) })).toBe(NOW + 80 * DAY)
    // Instagram via a user token: whichever comes first, the token or data access.
    expect(reauthDeadline('instagram', { expiresAt: NOW + 50 * DAY, refreshTokenEnc: null, extraJson: JSON.stringify({ dataAccessExpiresAt: NOW + 80 * DAY }) })).toBe(NOW + 50 * DAY)
    expect(reauthDeadline('instagram', null)).toBeNull()
  })

  it('tahap pengingat 7 hari dan 1 hari', () => {
    expect(reauthStage(NOW + 10 * DAY, NOW)).toBeNull()
    expect(reauthStage(NOW + 6 * DAY, NOW)).toBe(7)
    expect(reauthStage(NOW + 12 * 3600_000, NOW)).toBe(1)
    expect(reauthStage(NOW - 1, NOW)).toBeNull()
  })

  it('pengingat dikirim sekali per tahap, menyebut jadwal yang terdampak, dan diulang kalau tenggat berubah', async () => {
    await db.insert(channels).values({ id: 'ig', workspaceId: 'w', platform: 'instagram', externalId: 'I1', displayName: 'Oh Kok Bisa', handle: '@ohkokbisa', status: 'active', createdAt: NOW, updatedAt: NOW })
    await db.insert(channelTokens).values({ channelId: 'ig', accessTokenEnc: 'x', expiresAt: NOW + 6 * DAY, clientId: 'app', refreshedAt: NOW })
    await db.insert(contents).values({ id: 'c', workspaceId: 'w', source: 'manual', createdAt: NOW })
    await db.insert(targets).values([
      { id: 't1', workspaceId: 'w', contentId: 'c', channelId: 'ig', platform: 'instagram', format: 'reels', scheduledAt: NOW + 2 * DAY, status: 'scheduled', createdAt: NOW, updatedAt: NOW },
    ])
    await db.insert(contents).values({ id: 'c2', workspaceId: 'w', source: 'manual', createdAt: NOW })
    await db.insert(targets).values({ id: 't2', workspaceId: 'w', contentId: 'c2', channelId: 'ig', platform: 'instagram', format: 'reels', scheduledAt: NOW + 9 * DAY, status: 'scheduled', createdAt: NOW, updatedAt: NOW })

    expect(await remindReauth(db, NOW)).toEqual({ reminded: 1 })
    expect(await remindReauth(db, NOW + 3600_000)).toEqual({ reminded: 0 })
    let list = await db.select().from(notifications)
    expect(list).toHaveLength(1)
    expect(JSON.parse(list[0]!.dataJson)).toMatchObject({ channel: '@ohkokbisa', platform: 'instagram', deadline: NOW + 6 * DAY, targets: 1 })

    // One day left: second reminder.
    expect(await remindReauth(db, NOW + 5.5 * DAY)).toEqual({ reminded: 1 })
    // After reconnecting the deadline moves forward, and the stage is recalculated from the start later.
    await db.update(channelTokens).set({ expiresAt: NOW + 60 * DAY }).where(eq(channelTokens.channelId, 'ig'))
    expect(await remindReauth(db, NOW + 5.5 * DAY)).toEqual({ reminded: 0 })
    expect(await remindReauth(db, NOW + 54 * DAY)).toEqual({ reminded: 1 })
    list = await db.select().from(notifications)
    expect(list).toHaveLength(3)
  })

  it('teks Telegram menyebut tanggal dalam zona waktu tim dan jadwal yang terdampak', () => {
    const text = telegramText('reauth_required', { channel: '@ohkokbisa', platform: 'instagram', deadline: Date.UTC(2026, 10, 16, 2, 0), targets: 3 }, 'id', null, NOW, 'Asia/Jakarta')
    expect(text).toContain('Hubungkan ulang akun sebelum')
    expect(text).toContain('16 Nov')
    expect(text).toContain('09.00')
    expect(text).toContain('3 jadwal')
  })
})
