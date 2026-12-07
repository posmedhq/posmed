// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { asc, eq } from 'drizzle-orm'
import { channels, contents, jobs, targetEvents, targets, users, workspaces } from '../../server/db/schema'
import { cancelTarget, rescheduleTarget, retryTarget, scheduleAllDrafts, scheduleDraft, shiftTargets } from '../../server/publishing/targets'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-tops-')
const NOW = Date.UTC(2026, 10, 9, 3, 0)
const HOUR = 3_600_000
let seq = 0

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values([{ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW }, { id: 'w2', slug: 'w2', name: 'W2', ownerUserId: 'u', createdAt: NOW }])
  await db.insert(channels).values({ id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI', createdAt: NOW, updatedAt: NOW })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

async function make(status: 'draft' | 'scheduled' | 'failed' | 'published', at = NOW + HOUR, text: { title?: string | null, text?: string | null } = { title: 'Kenapa es batu bening?', text: 'Caption' }) {
  const n = ++seq
  await db.insert(contents).values({ id: `c${n}`, workspaceId: 'w', source: 'manual', title: text.title ?? null, text: text.text ?? null, createdAt: NOW })
  await db.insert(targets).values({ id: `t${n}`, workspaceId: 'w', contentId: `c${n}`, channelId: 'yt', platform: 'youtube', format: 'short', scheduledAt: at, status, attempts: status === 'failed' ? 4 : 0, lastErrorCode: status === 'failed' ? 'timeout' : null, createdAt: NOW, updatedAt: NOW })
  if (status === 'scheduled') await db.insert(jobs).values({ id: `j${n}`, targetId: `t${n}`, runAt: at, state: 'queued', attempt: 1, createdAt: NOW })
  return `t${n}`
}
const queuedJobs = async (id: string) => (await db.select().from(jobs).where(eq(jobs.targetId, id)).orderBy(asc(jobs.createdAt))).filter(j => j.state === 'queued')

describe('operasi target', () => {
  it('jadwal ulang target terjadwal mengganti job antrean ke jam baru', async () => {
    const id = await make('scheduled')
    const res = await rescheduleTarget(db, 'w', id, NOW + 3 * HOUR, 'u', 'drag', NOW)
    expect(res).toMatchObject({ ok: true, target: { scheduledAt: NOW + 3 * HOUR } })
    // A YouTube target is uploaded 30 minutes before the schedule, then YouTube publishes it via publishAt.
    expect((await queuedJobs(id)).map(j => j.runAt)).toEqual([NOW + 3 * HOUR - 30 * 60_000])
    const [ev] = await db.select().from(targetEvents).where(eq(targetEvents.targetId, id))
    expect(ev).toMatchObject({ event: 'rescheduled', source: 'drag', actorUserId: 'u' })
  })

  it('jadwal ulang ke masa lalu, target yang sudah tayang, dan target tim lain ditolak', async () => {
    const id = await make('scheduled')
    expect(await rescheduleTarget(db, 'w', id, NOW - HOUR, 'u', 'manual', NOW)).toMatchObject({ ok: false, code: 'time_in_past' })
    expect(await rescheduleTarget(db, 'w', id, NOW + 32 * 24 * HOUR, 'u', 'manual', NOW, 30)).toMatchObject({ ok: false, status: 422, code: 'time_too_far' })
    expect(await rescheduleTarget(db, 'w', id, NOW + 367 * 24 * HOUR, 'u', 'manual', NOW)).toMatchObject({ ok: false, code: 'time_too_far' })
    expect(await rescheduleTarget(db, 'w', id, NOW + 30 * 24 * HOUR, 'u', 'manual', NOW, 30)).toMatchObject({ ok: true })
    expect(await rescheduleTarget(db, 'w', await make('published'), NOW + HOUR, 'u', 'manual', NOW)).toMatchObject({ ok: false, status: 409, code: 'target_locked' })
    expect(await rescheduleTarget(db, 'w2', id, NOW + HOUR, 'u', 'manual', NOW)).toMatchObject({ ok: false, status: 404 })
  })

  it('membatalkan menghentikan job antrean, dan target tayang tidak bisa dibatalkan', async () => {
    const id = await make('scheduled')
    expect(await cancelTarget(db, 'w', id, 'u', NOW)).toMatchObject({ ok: true, target: { status: 'cancelled' } })
    expect(await queuedJobs(id)).toEqual([])
    expect(await cancelTarget(db, 'w', await make('published'), 'u', NOW)).toMatchObject({ ok: false, code: 'invalid_transition' })
  })

  it('coba lagi target gagal membuat job sekarang dan mengosongkan error', async () => {
    const id = await make('failed', NOW - HOUR)
    const res = await retryTarget(db, 'w', id, 'u', NOW)
    expect(res).toMatchObject({ ok: true, target: { status: 'scheduled', scheduledAt: NOW } })
    expect((await queuedJobs(id)).map(j => [j.runAt, j.attempt])).toEqual([[NOW, 1]])
    expect((await db.select().from(targets).where(eq(targets.id, id)))[0]).toMatchObject({ attempts: 0, lastErrorCode: null })
  })

  it('draft dijadwalkan membuat job, kecuali jamnya sudah lewat', async () => {
    const id = await make('draft')
    expect(await scheduleDraft(db, 'w', id, 'u', NOW)).toMatchObject({ ok: true, target: { status: 'scheduled' } })
    expect((await queuedJobs(id)).map(j => j.runAt)).toEqual([NOW + HOUR - 30 * 60_000])
    expect(await scheduleDraft(db, 'w', await make('draft', NOW - HOUR), 'u', NOW)).toMatchObject({ ok: false, code: 'time_in_past' })
  })

  it('jadwal ulang draft tidak membuat job', async () => {
    const id = await make('draft')
    await rescheduleTarget(db, 'w', id, NOW + 5 * HOUR, 'u', 'manual', NOW)
    expect(await queuedJobs(id)).toEqual([])
  })
})

describe('draft tanpa teks', () => {
  it('draft tanpa caption atau judul tidak bisa dijadwalkan sampai teksnya diisi', async () => {
    const noCaption = await make('draft', NOW + HOUR, { title: 'Judul', text: null })
    expect(await scheduleDraft(db, 'w', noCaption, 'u', NOW)).toMatchObject({ ok: false, status: 422, fields: { text: 'required' } })
    const noTitle = await make('draft', NOW + HOUR, { title: null, text: 'Caption' })
    expect(await scheduleDraft(db, 'w', noTitle, 'u', NOW)).toMatchObject({ ok: false, fields: { title: 'required' } })
    // Account-specific text is enough to schedule.
    await db.update(targets).set({ textJson: JSON.stringify({ title: 'Judul akun' }) }).where(eq(targets.id, noTitle))
    expect(await scheduleDraft(db, 'w', noTitle, 'u', NOW)).toMatchObject({ ok: true })
  })

  it('jadwalkan semua draft satu video, yang gagal dikembalikan per target', async () => {
    const first = await make('draft', NOW + HOUR)
    const contentId = (await db.select().from(targets).where(eq(targets.id, first)))[0]!.contentId
    // Second draft on a different YouTube account, because a video only gets one target per account.
    await db.insert(channels).values({ id: 'yt2', workspaceId: 'w', platform: 'youtube', externalId: 'UC2', displayName: 'Kanal Dua', createdAt: NOW, updatedAt: NOW })
    const past = 'tlewat'
    await db.insert(targets).values({ id: past, workspaceId: 'w', contentId, channelId: 'yt2', platform: 'youtube', format: 'short', scheduledAt: NOW - HOUR, status: 'draft', createdAt: NOW, updatedAt: NOW })
    const res = await scheduleAllDrafts(db, 'w', contentId, 'u', NOW)
    expect(res.scheduled).toEqual([first])
    expect(res.failed).toEqual([{ targetId: past, code: 'time_in_past' }])
    expect(await scheduleAllDrafts(db, 'w2', contentId, 'u', NOW)).toEqual({ scheduled: [], failed: [] })
  })
})

describe('geser massal', () => {
  // Its own time range (starting at T) so targets from other tests in the same workspace aren't counted.
  const T = NOW + 1000 * HOUR
  it('menggeser target yang belum dikirim dalam rentang dengan jam tetap, mencatat bulk_shift', async () => {
    const a = await make('scheduled', T + 2 * HOUR)
    const b = await make('draft', T + 30 * HOUR)
    const done = await make('published', T + 3 * HOUR)
    const later = await make('scheduled', T + 400 * HOUR)
    const range = { from: T, to: T + 48 * HOUR }
    expect(await shiftTargets(db, 'w', { days: 1, ...range, dryRun: true }, 'u', NOW)).toMatchObject({ count: 2, shifted: [] })
    const res = await shiftTargets(db, 'w', { days: 1, ...range }, 'u', NOW)
    expect(res.shifted.sort()).toEqual([a, b].sort())
    const rows = await db.select().from(targets)
    expect(rows.find(r => r.id === a)!.scheduledAt).toBe(T + 26 * HOUR)
    expect(rows.find(r => r.id === done)!.scheduledAt).toBe(T + 3 * HOUR)
    expect(rows.find(r => r.id === later)!.scheduledAt).toBe(T + 400 * HOUR)
    expect((await queuedJobs(a)).map(j => j.runAt)).toEqual([T + 26 * HOUR - 30 * 60_000])
    const [ev] = (await db.select().from(targetEvents).where(eq(targetEvents.targetId, a)))
    expect(ev).toMatchObject({ event: 'rescheduled', source: 'bulk_shift' })
  })

  it('maju ke masa lalu dilewati dengan alasannya, filter platform dan workspace lain', async () => {
    const soon = await make('scheduled', T + 5 * HOUR)
    const res = await shiftTargets(db, 'w', { days: -1, from: T + 4 * HOUR, to: T + 6 * HOUR }, 'u', T)
    expect(res.skipped).toEqual([{ targetId: soon, code: 'time_in_past' }])
    expect(await shiftTargets(db, 'w', { days: 1, from: T + 4 * HOUR, to: T + 6 * HOUR, platforms: ['tiktok'], dryRun: true }, 'u', T)).toMatchObject({ count: 0 })
    expect(await shiftTargets(db, 'w2', { days: 1, from: NOW, dryRun: true }, 'u', NOW)).toMatchObject({ count: 0 })
  })
})
