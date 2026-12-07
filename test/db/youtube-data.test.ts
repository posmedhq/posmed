// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { channels, contents, targets, users, workspaces } from '../../server/db/schema'
import { forgetYouTubeData, refreshYouTubeChannels, removeRevokedYouTube } from '../../server/publishing/youtube-data'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-ytdata-')
const NOW = Date.UTC(2026, 11, 3, 6)
const DAY = 86_400_000

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
  await db.insert(channels).values([
    { id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'Lama', createdAt: NOW - 40 * DAY, updatedAt: NOW - 25 * DAY },
    { id: 'yt2', workspaceId: 'w', platform: 'youtube', externalId: 'UC2', displayName: 'Baru', createdAt: NOW, updatedAt: NOW - DAY },
  ])
  await db.insert(contents).values({ id: 'c', workspaceId: 'w', caption: 'x', source: 'manual', createdAt: NOW })
  await db.insert(targets).values({ id: 't', workspaceId: 'w', contentId: 'c', channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: NOW, status: 'published', platformPostId: 'vid', platformPostUrl: 'https://youtu.be/vid', statsJson: '{"views":1}', statsAt: NOW, publishedAt: NOW, createdAt: NOW, updatedAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('data YouTube', () => {
  it('channel yang berumur 20 hari diperbarui, yang baru dibiarkan', async () => {
    const seen: string[] = []
    const res = await refreshYouTubeChannels(db, {
      now: NOW,
      token: async (c) => {
        seen.push(c.id)
        return 'tok'
      },
      fetchChannels: async () => [{ id: 'UC1', title: 'Nama Baru', handle: '@baru', avatarUrl: 'https://yt/a.jpg' }],
    })
    expect(seen).toEqual(['yt'])
    expect(res).toEqual({ updated: 1, failed: 0 })
    const [row] = await db.select().from(channels).where(eq(channels.id, 'yt'))
    expect(row).toMatchObject({ displayName: 'Nama Baru', handle: '@baru', avatarUrl: 'https://yt/a.jpg', updatedAt: NOW })
  })

  it('memutus channel menghapus ID, link, dan statistik video, judul tetap', async () => {
    await forgetYouTubeData(db, 'yt')
    const [row] = await db.select().from(targets).where(eq(targets.id, 't'))
    expect(row).toMatchObject({ platformPostId: null, platformPostUrl: null, statsJson: null, statsAt: null, status: 'published' })
  })

  it('channel yang menunggu dihubungkan ulang lebih dari 5 hari dihapus bersama datanya', async () => {
    await db.insert(channels).values([
      { id: 'rv', workspaceId: 'w', platform: 'youtube', externalId: 'UC3', displayName: 'Dicabut', status: 'reauth_required', createdAt: NOW, updatedAt: NOW - 6 * DAY },
      { id: 'rv2', workspaceId: 'w', platform: 'youtube', externalId: 'UC4', displayName: 'Baru dicabut', status: 'reauth_required', createdAt: NOW, updatedAt: NOW - DAY },
    ])
    await db.insert(contents).values({ id: 'c2', workspaceId: 'w', caption: 'x', source: 'manual', createdAt: NOW })
    await db.insert(targets).values({ id: 't2', workspaceId: 'w', contentId: 'c2', channelId: 'rv', platform: 'youtube', format: 'short', scheduledAt: NOW, status: 'published', platformPostId: 'vid2', publishedAt: NOW, createdAt: NOW, updatedAt: NOW })
    expect(await removeRevokedYouTube(db, NOW)).toEqual({ removed: 1 })
    expect((await db.select().from(channels).where(eq(channels.id, 'rv'))).length).toBe(0)
    expect((await db.select().from(channels).where(eq(channels.id, 'rv2'))).length).toBe(1)
    const [row] = await db.select().from(targets).where(eq(targets.id, 't2'))
    expect(row).toMatchObject({ platformPostId: null, channelId: null })
  })
})
