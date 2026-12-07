// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { brands, channels, contents, jobs, notifications, planLimits, systemLogs, targets, users, workspaceIntegrations, workspaces } from '../../server/db/schema'
import { runPublishing } from '../../server/publishing/engine'
import { fakeAdapter } from '../../server/publishing/fake'
import { deliverNotifications, TELEGRAM_MAX_AGE_MS } from '../../server/notifications/deliver'
import { cleanupNotifications } from '../../server/notifications/cleanup'
import { historyVisibleSince } from '../../server/utils/history'
import { insertNotification } from '../../server/notifications/record'
import { encryptSecret } from '../../server/utils/secrets'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-notif-')
const T0 = Date.UTC(2026, 10, 10, 0, 0)
const KEY = Buffer.alloc(32, 7).toString('base64')
const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'
let seq = 0

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: T0, createdAt: T0 })
  await db.insert(workspaces).values({ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: T0 })
  await db.insert(brands).values({ id: 'b', workspaceId: 'w', name: 'Oh Kok Bisa', slug: 'ohkokbisa', timezone: 'Asia/Jakarta', createdAt: T0, updatedAt: T0 })
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI Labs', handle: 'jitilabs', createdAt: T0, updatedAt: T0 })
})
beforeEach(async () => {
  await db.delete(contents)
  await db.delete(notifications)
  await db.delete(systemLogs)
  await db.delete(workspaceIntegrations)
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function schedule(text: string) {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId: 'w', brandId: 'b', title: `Video ${n}`, text, source: 'manual', createdAt: T0 })
  await db.insert(targets).values({ id: `t${n}`, workspaceId: 'w', contentId: `c${n}`, channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: T0, status: 'scheduled', createdAt: T0, updatedAt: T0 })
  await db.insert(jobs).values({ id: `j${n}`, targetId: `t${n}`, runAt: T0, state: 'queued', attempt: 1, createdAt: T0 })
  return `t${n}`
}

async function telegram(config: Record<string, unknown> = {}) {
  await db.insert(workspaceIntegrations).values({
    id: 'tg',
    workspaceId: 'w',
    kind: 'telegram',
    configJson: JSON.stringify({ enabled: true, chatId: '-100123', events: {}, ...config }),
    secretEnc: await encryptSecret(TOKEN, KEY),
    createdAt: T0,
    updatedAt: T0,
  })
}

// Fake fetch for Telegram: records calls and answers with the requested status.
// Status per method can be set via statusFor, for example sendPhoto rejected but sendMessage succeeding.
function fakeTelegram(status = 200, description = 'ok', statusFor: Record<string, number> = {}) {
  const calls: { url: string, body: Record<string, unknown> }[] = []
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init.body)) })
    const code = statusFor[url.split('/').pop()!] ?? status
    const ok = code === 200
    return new Response(JSON.stringify(ok ? { ok: true, result: {} } : { ok: false, error_code: code, description }), { status: code })
  }
  return { calls, fetchImpl }
}

type Cover = (workspaceId: string, path: string) => Promise<Blob | null>
const deliver = (fetchImpl: ReturnType<typeof fakeTelegram>['fetchImpl'], now = T0, cover?: Cover) =>
  deliverNotifications(db, { now, encryptionKey: KEY, origin: 'https://posmed.contoh.id', fetchImpl, cover })

describe('notifikasi dari mesin publish', () => {
  it('terbit dan gagal membuat notifikasi beserta log, percobaan ulang hanya log', async () => {
    const ok = await schedule('biasa')
    const bad = await schedule('#gagal')
    const later = await schedule('#gagalsementara')
    await runPublishing(db, { adapterFor: () => fakeAdapter, now: T0 })

    const list = await db.select().from(notifications)
    expect(list.map(n => [n.targetId, n.event]).sort()).toEqual([[bad, 'failed'], [ok, 'published']].sort())
    const published = list.find(n => n.event === 'published')!
    expect(JSON.parse(published.dataJson)).toMatchObject({ title: expect.stringContaining('Video'), brand: 'Oh Kok Bisa', channel: '@jitilabs', platform: 'youtube' })
    expect(published.brandId).toBe('b')

    const logs = await db.select().from(systemLogs)
    expect(logs.map(l => [l.refId, l.code, l.level]).sort()).toEqual([
      [later, 'publish_retry', 'warn'],
      [ok, 'publish_ok', 'info'],
      [bad, 'publish_failed', 'error'],
    ].sort())
  })
})

describe('pengiriman Telegram', () => {
  it('tanpa saluran Telegram notifikasi ditandai skipped tanpa memanggil API', async () => {
    await schedule('biasa')
    await runPublishing(db, { adapterFor: () => fakeAdapter, now: T0 })
    const tg = fakeTelegram()
    expect(await deliver(tg.fetchImpl)).toMatchObject({ sent: 0, skipped: 1 })
    expect(tg.calls).toHaveLength(0)
  })

  it('mengirim ke chat yang diatur dengan link ke dashboard, lalu tidak mengirim ulang', async () => {
    await telegram()
    await schedule('biasa')
    await runPublishing(db, { adapterFor: () => fakeAdapter, now: T0 })
    const tg = fakeTelegram()
    expect(await deliver(tg.fetchImpl)).toMatchObject({ sent: 1 })
    expect(tg.calls).toHaveLength(1)
    expect(tg.calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`)
    expect(tg.calls[0]!.body).toMatchObject({ chat_id: '-100123', parse_mode: 'HTML' })
    expect(tg.calls[0]!.body.text).toContain('Terbit')
    expect(tg.calls[0]!.body.text).toContain('https://posmed.contoh.id/video/c')
    const [n] = await db.select().from(notifications)
    expect(n).toMatchObject({ telegramStatus: 'sent', sentTelegramAt: T0, telegramAttempts: 1 })
    expect(await deliver(tg.fetchImpl)).toMatchObject({ sent: 0 })
    expect(tg.calls).toHaveLength(1)
  })

  it('jenis yang dimatikan tidak dikirim', async () => {
    await telegram({ events: { published: false } })
    await schedule('biasa')
    await runPublishing(db, { adapterFor: () => fakeAdapter, now: T0 })
    const tg = fakeTelegram()
    expect(await deliver(tg.fetchImpl)).toMatchObject({ skipped: 1 })
    expect(tg.calls).toHaveLength(0)
  })

  describe('cover video', () => {
    const jpeg = new Blob([new Uint8Array([0xFF, 0xD8, 0xFF])], { type: 'image/jpeg' })
    async function published() {
      await telegram()
      const target = await schedule('biasa')
      await db.update(contents).set({ coverPath: 'w/covers/abc.jpg' }).where(eq(contents.id, target.replace('t', 'c')))
      await runPublishing(db, { adapterFor: () => fakeAdapter, now: T0 })
    }

    it('dikirim sebagai foto dengan pesan sebagai caption', async () => {
      await published()
      const read: string[] = []
      const tg = fakeTelegram()
      expect(await deliver(tg.fetchImpl, T0, async (ws, path) => (read.push(`${ws}:${path}`), jpeg))).toMatchObject({ sent: 1 })
      expect(read).toEqual(['w:w/covers/abc.jpg'])
      expect(tg.calls).toHaveLength(1)
      expect(tg.calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendPhoto`)
      expect(tg.calls[0]!.body).toMatchObject({ chat_id: '-100123', parse_mode: 'HTML' })
      expect(tg.calls[0]!.body.caption).toContain('Terbit')
      expect(tg.calls[0]!.body.photo).toBeInstanceOf(Blob)
    })

    it('foto ditolak Telegram, pesan tetap terkirim sebagai teks', async () => {
      await published()
      const tg = fakeTelegram(200, 'Bad Request: IMAGE_PROCESS_FAILED', { sendPhoto: 400 })
      expect(await deliver(tg.fetchImpl, T0, async () => jpeg)).toMatchObject({ sent: 1, failed: 0 })
      expect(tg.calls.map(c => c.url.split('/').pop())).toEqual(['sendPhoto', 'sendMessage'])
      const [n] = await db.select().from(notifications)
      expect(n).toMatchObject({ telegramStatus: 'sent' })
    })

    it('cover tidak terbaca atau tidak ada, dikirim sebagai teks', async () => {
      await published()
      const tg = fakeTelegram()
      expect(await deliver(tg.fetchImpl, T0, () => Promise.reject(new Error('bucket mati')))).toMatchObject({ sent: 1 })
      expect(tg.calls.map(c => c.url.split('/').pop())).toEqual(['sendMessage'])
    })

    it('pesan lebih dari 1024 karakter (inbox TikTok dengan caption panjang) tidak memakai foto', async () => {
      await published()
      const [c] = await db.select({ id: contents.id }).from(contents)
      await db.delete(notifications)
      await insertNotification(db, { workspaceId: 'w', event: 'awaiting_manual', contentId: c!.id, data: { title: 'Video', platform: 'tiktok', caption: 'x'.repeat(1100) }, now: T0 }).run()
      const tg = fakeTelegram()
      let asked = 0
      expect(await deliver(tg.fetchImpl, T0, async () => (asked++, jpeg))).toMatchObject({ sent: 1 })
      expect(asked).toBe(0)
      expect(tg.calls.map(c => c.url.split('/').pop())).toEqual(['sendMessage'])
    })
  })

  it('dua pengiriman bersamaan tidak mengirim pesan yang sama dua kali', async () => {
    await telegram()
    for (let i = 0; i < 4; i++) await insertNotification(db, { workspaceId: 'w', event: 'published', data: { title: `N${i}` }, now: T0 + i }).run()
    const tg = fakeTelegram()
    await Promise.all([deliver(tg.fetchImpl, T0 + 10), deliver(tg.fetchImpl, T0 + 10)])
    expect(tg.calls).toHaveLength(4)
  })

  it('error sementara dicoba ulang, setelah tiga kali ditandai gagal', async () => {
    await telegram()
    await insertNotification(db, { workspaceId: 'w', event: 'failed', data: { title: 'X', errorCode: 'quota', error: 'Kuota <habis>' }, now: T0 }).run()
    const tg = fakeTelegram(502, 'Bad Gateway')
    await deliver(tg.fetchImpl)
    await deliver(tg.fetchImpl)
    expect((await db.select().from(notifications))[0]).toMatchObject({ telegramStatus: 'pending', telegramAttempts: 2 })
    await deliver(tg.fetchImpl)
    expect((await db.select().from(notifications))[0]).toMatchObject({ telegramStatus: 'failed', telegramAttempts: 3, telegramError: 'Bad Gateway' })
    // The error text is escaped for Telegram HTML.
    expect(tg.calls[0]!.body.text).toContain('Kuota &lt;habis&gt;')
    const logs = await db.select().from(systemLogs)
    expect(logs.map(l => l.code).sort()).toEqual(['telegram_failed', 'telegram_retry', 'telegram_retry'])
  })

  it('bot diblokir langsung gagal dan status saluran jadi error', async () => {
    await telegram()
    await insertNotification(db, { workspaceId: 'w', event: 'published', data: {}, now: T0 }).run()
    await deliver(fakeTelegram(403, 'Forbidden: bot was blocked by the user').fetchImpl)
    expect((await db.select().from(notifications))[0]).toMatchObject({ telegramStatus: 'failed', telegramAttempts: 1 })
    expect((await db.select().from(workspaceIntegrations))[0]).toMatchObject({ status: 'error', lastError: 'Forbidden: bot was blocked by the user' })
  })

  it('notifikasi yang tertahan lebih dari sehari tidak dikirim lagi', async () => {
    await telegram()
    await insertNotification(db, { workspaceId: 'w', event: 'published', data: {}, now: T0 }).run()
    const tg = fakeTelegram()
    expect(await deliver(tg.fetchImpl, T0 + TELEGRAM_MAX_AGE_MS + 1)).toMatchObject({ expired: 1, sent: 0 })
    expect(tg.calls).toHaveLength(0)
  })
})

describe('pembersihan', () => {
  it('notifikasi lebih dari 90 hari dan log lebih dari 365 hari dihapus, log lebih muda tetap disimpan', async () => {
    const DAY = 86_400_000
    await insertNotification(db, { workspaceId: 'w', event: 'published', data: {}, now: T0 }).run()
    await insertNotification(db, { workspaceId: 'w', event: 'published', data: {}, now: T0 + 80 * DAY }).run()
    await db.insert(systemLogs).values([
      { id: 'l1', workspaceId: 'w', source: 'api', level: 'info', code: 'old', createdAt: T0 },
      { id: 'l2', workspaceId: 'w', source: 'api', level: 'info', code: 'new', createdAt: T0 + 80 * DAY },
    ])
    await cleanupNotifications(db, T0 + 91 * DAY)
    expect(await db.select().from(notifications)).toHaveLength(1)
    // 91 days is past every plan's visible window, but logs are kept a year for audit.
    expect((await db.select().from(systemLogs)).map(l => l.code).sort()).toEqual(['new', 'old'])
    await cleanupNotifications(db, T0 + 366 * DAY)
    expect((await db.select().from(systemLogs)).map(l => l.code)).toEqual(['new'])
    expect(await db.select().from(notifications).where(eq(notifications.createdAt, T0))).toHaveLength(0)
  })
  it('Riwayat sistem yang sudah tersembunyi tidak muncul lagi walau naik paket, CE tanpa batas', async () => {
    const DAY = 86_400_000
    expect(await historyVisibleSince(db, 'w', T0)).toBeNull()
    // On a 7-day plan, an hourly cleanup at day 30 hides everything before day 23.
    await db.update(planLimits).set({ historyDays: 7 }).where(eq(planLimits.plan, 'ce'))
    await cleanupNotifications(db, T0 + 30 * DAY)
    expect(await historyVisibleSince(db, 'w', T0 + 30 * DAY)).toBe(T0 + 23 * DAY)
    // Upgrading to 90 days the next day doesn't bring back what was already hidden.
    await db.update(planLimits).set({ historyDays: 90 }).where(eq(planLimits.plan, 'ce'))
    expect(await historyVisibleSince(db, 'w', T0 + 31 * DAY)).toBe(T0 + 23 * DAY)
    await cleanupNotifications(db, T0 + 31 * DAY)
    expect(await historyVisibleSince(db, 'w', T0 + 31 * DAY)).toBe(T0 + 23 * DAY)
    await db.update(planLimits).set({ historyDays: null }).where(eq(planLimits.plan, 'ce'))
    await db.update(workspaces).set({ historyHiddenBefore: null }).where(eq(workspaces.id, 'w'))
  })
})
