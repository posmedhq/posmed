// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { createHmac } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { brands, channels, contents, notifications, targets, users, webhookDeliveries, webhooks, workspaces } from '../../server/db/schema'
import { insertNotification } from '../../server/notifications/record'
import { MAX_ATTEMPTS, queueWebhookDeliveries, RETRY_DELAYS_MS, sendWebhookDeliveries, type FetchLike } from '../../server/webhooks/deliver'
import { encryptSecret } from '../../server/utils/secrets'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-webhook-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const KEY = Buffer.alloc(32, 7).toString('base64')
const SECRET = 'whsec_uji'

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(brands).values({ id: 'b', workspaceId: 'w', name: 'Oh Kok Bisa', slug: 'ohkokbisa', timezone: 'Asia/Jakarta', createdAt: T0, updatedAt: T0 })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI Labs', handle: 'jitilabs', createdAt: T0, updatedAt: T0 })
  await db.insert(contents).values({ id: 'c1', workspaceId: 'w', brandId: 'b', title: 'Kenapa es batu bening?', source: 'api', createdAt: T0 })
  await db.insert(targets).values({ id: 't1', workspaceId: 'w', contentId: 'c1', channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: T0, status: 'published', publishedAt: T0, platformPostId: 'abc123', platformPostUrl: 'https://youtube.com/shorts/abc123', createdAt: T0, updatedAt: T0 })
})
beforeEach(async () => {
  await db.delete(webhookDeliveries)
  await db.delete(webhooks)
  await db.delete(notifications)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function hook(events = ['target.published', 'target.failed'], createdAt = T0 - 1) {
  await db.insert(webhooks).values({ id: 'h', workspaceId: 'w', url: 'https://hooks.contoh.id/posmed', secretEnc: await encryptSecret(SECRET, KEY), eventsJson: JSON.stringify(events), createdAt, updatedAt: createdAt })
}
const notify = (event: 'published' | 'failed' | 'awaiting_manual', now = T0, data: Record<string, unknown> = {}) =>
  insertNotification(db, { workspaceId: 'w', event, brandId: 'b', contentId: 'c1', targetId: 't1', data: { title: 'Kenapa es batu bening?', ...data }, now })

// Fake receiver: records deliveries and answers with statuses in order.
function receiver(...statuses: (number | 'timeout')[]) {
  const calls: { url: string, headers: Record<string, string>, body: string }[] = []
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) })
    const s = statuses.shift() ?? 200
    if (s === 'timeout') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    return { status: s }
  }
  return { calls, fetchImpl }
}

describe('webhook keluar', () => {
  it('notifikasi tayang dikirim sekali dengan payload, tanda tangan, dan header yang benar', async () => {
    await hook()
    await notify('published')
    expect(await queueWebhookDeliveries(db, T0 + 1000)).toBe(1)
    // The next tick doesn't create a duplicate delivery.
    expect(await queueWebhookDeliveries(db, T0 + 2000)).toBe(0)
    const r = receiver(200)
    expect(await sendWebhookDeliveries(db, { encryptionKey: KEY, fetchImpl: r.fetchImpl, now: T0 + 3000 })).toEqual({ sent: 1, failed: 0, retry: 0 })
    expect(r.calls).toHaveLength(1)
    const call = r.calls[0]!
    const payload = JSON.parse(call.body)
    expect(payload).toMatchObject({
      version: 1, event: 'target.published', created_at: new Date(T0).toISOString(),
      data: { target_id: 't1', content_id: 'c1', channel_id: 'yt', brand: 'ohkokbisa', platform: 'youtube', account: 'jitilabs', status: 'published', external_post_id: 'abc123', post_url: 'https://youtube.com/shorts/abc123', error_code: null },
    })
    expect(call.headers['x-posmed-delivery']).toBe(payload.id)
    expect(call.headers['x-posmed-event']).toBe('target.published')
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(call.headers['x-posmed-signature']!)!
    expect(v1).toBe(createHmac('sha256', SECRET).update(`${t}.${call.body}`).digest('hex'))
    const [row] = await db.select().from(webhooks)
    expect(row).toMatchObject({ lastStatus: '200', lastSentAt: T0 + 3000 })
    // Already delivered, not sent again.
    expect(await sendWebhookDeliveries(db, { encryptionKey: KEY, fetchImpl: r.fetchImpl, now: T0 + 999_999 })).toEqual({ sent: 0, failed: 0, retry: 0 })
  })

  it('gagal dicoba lagi 3 kali dengan jeda bertahap, id kiriman tetap sama, lalu berhenti', async () => {
    await hook()
    await notify('failed', T0, { errorCode: 'token_expired', error: 'Token kedaluwarsa' })
    await queueWebhookDeliveries(db, T0)
    const r = receiver(500, 'timeout', 502, 503)
    let now = T0
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await sendWebhookDeliveries(db, { encryptionKey: KEY, fetchImpl: r.fetchImpl, now })
      // Nothing is sent before the retry delay has passed.
      if (i < RETRY_DELAYS_MS.length) {
        await sendWebhookDeliveries(db, { encryptionKey: KEY, fetchImpl: r.fetchImpl, now: now + RETRY_DELAYS_MS[i]! - 1 })
        now += RETRY_DELAYS_MS[i]!
      }
    }
    expect(r.calls).toHaveLength(MAX_ATTEMPTS)
    expect(new Set(r.calls.map(c => c.headers['x-posmed-delivery'])).size).toBe(1)
    expect(JSON.parse(r.calls[0]!.body).data).toMatchObject({ status: 'failed', error_code: 'token_expired', error: 'Token kedaluwarsa' })
    const [d] = await db.select().from(webhookDeliveries)
    expect(d).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS, responseStatus: 503, error: 'http_503' })
  })

  it('hanya event yang dipilih, pengingat TikTok tidak dikirim ulang, notifikasi sebelum webhook dibuat dilewati', async () => {
    await hook(['target.awaiting_manual'], T0)
    await notify('published', T0 + 10)
    await notify('awaiting_manual', T0 - 5)
    await notify('awaiting_manual', T0 + 20)
    await notify('awaiting_manual', T0 + 30, { reminder: 1 })
    expect(await queueWebhookDeliveries(db, T0 + 1000)).toBe(1)
    const [d] = await db.select().from(webhookDeliveries)
    expect(d!.event).toBe('target.awaiting_manual')
  })

  it('notifikasi bertanggal nanti (YouTube publishAt) baru dikirim saat waktunya tiba', async () => {
    await hook()
    await notify('published', T0 + 60_000)
    expect(await queueWebhookDeliveries(db, T0)).toBe(0)
    expect(await queueWebhookDeliveries(db, T0 + 60_000)).toBe(1)
  })

  it('webhook yang dijeda tidak mengantre dan tidak mengirim', async () => {
    await hook()
    await notify('published')
    await db.update(webhooks).set({ status: 'disabled' }).where(eq(webhooks.id, 'h'))
    expect(await queueWebhookDeliveries(db, T0 + 1000)).toBe(0)
  })

  it('alamat lokal tidak dikirimi, langsung gagal tanpa dicoba ulang', async () => {
    await hook()
    await db.update(webhooks).set({ url: 'https://127.0.0.1/hook' }).where(eq(webhooks.id, 'h'))
    await notify('published')
    await queueWebhookDeliveries(db, T0)
    const r = receiver()
    expect(await sendWebhookDeliveries(db, { encryptionKey: KEY, fetchImpl: r.fetchImpl, now: T0 })).toEqual({ sent: 0, failed: 1, retry: 0 })
    expect(r.calls).toHaveLength(0)
    const [d] = await db.select().from(webhookDeliveries)
    expect(d).toMatchObject({ status: 'failed', error: 'private_address' })
  })
})
