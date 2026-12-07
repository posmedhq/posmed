// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { channels, contents, jobs, systemLogs, targets, users, workspaces } from '../../server/db/schema'
import { runPublishing } from '../../server/publishing/engine'
import { PublishError, type PublishAdapter } from '../../server/publishing/types'
import { youtubeError } from '../../server/publishing/youtube'
import { metaPublishError } from '../../server/publishing/facebook'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-errdetail-')
const NOW = Date.UTC(2026, 10, 10, 3, 0)

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'Y', displayName: 'Oh Kok Bisa', createdAt: NOW, updatedAt: NOW })
  await db.insert(contents).values({ id: 'c', workspaceId: 'w', title: 'Kenapa es batu bening?', text: 'Caption', source: 'manual', createdAt: NOW })
  await db.insert(targets).values({ id: 't', workspaceId: 'w', contentId: 'c', channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: NOW, status: 'scheduled', createdAt: NOW, updatedAt: NOW })
  await db.insert(jobs).values({ id: 'j', targetId: 't', runAt: NOW, state: 'queued', attempt: 1, createdAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('detail error platform', () => {
  it('respons mentah dari adapter tercatat di Riwayat sistem saat gagal', async () => {
    const adapter: PublishAdapter = {
      async step() {
        throw new PublishError('youtube_invalid', 'Data video ditolak YouTube.', true).withDetail({ status: 400, body: { error: { message: 'Bad title' } } })
      },
    }
    await runPublishing(db, { adapterFor: () => adapter, now: NOW })
    const [log] = (await db.select().from(systemLogs)).filter(l => l.code === 'publish_failed')
    const data = JSON.parse(log!.dataJson!) as { detail: string }
    expect(JSON.parse(data.detail)).toEqual({ status: 400, body: { error: { message: 'Bad title' } } })
  })

  it('helper YouTube dan Meta menyimpan status dan badan respons', async () => {
    const yt = await youtubeError(new Response(JSON.stringify({ error: { message: 'Quota', errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 }))
    expect(yt).toMatchObject({ code: 'youtube_quota', detail: { status: 403, body: { error: { message: 'Quota' } } } })
    const meta = metaPublishError(400, { error: { code: 100, message: 'Invalid parameter', fbtrace_id: 'abc' } } as never)
    expect(meta.detail).toEqual({ status: 400, body: { error: { code: 100, message: 'Invalid parameter', fbtrace_id: 'abc' } } })
  })
})
