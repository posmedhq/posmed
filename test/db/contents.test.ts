// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { brandChannels, brands, channels, contents, jobs, targetEvents, targets, uploads, users, workspaces } from '../../server/db/schema'
import { createContent, updateContent, type ContentInput } from '../../server/publishing/contents'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-content-')
// 9 Nov 2026 10.00 WIB
const NOW = Date.UTC(2026, 10, 9, 3, 0)
const ok = { ok: true, reasons: [] }
const tooLong = { ok: false, reasons: [{ code: 'too_long', max: 90 }] }

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await db.insert(users).values({ id: 'u', email: 'u@contoh.id', name: 'U', plan: 'ce', billingAnchorAt: NOW, createdAt: NOW })
  await db.insert(workspaces).values([{ id: 'w', slug: 'w', name: 'W', ownerUserId: 'u', createdAt: NOW }, { id: 'w2', slug: 'w2', name: 'W2', ownerUserId: 'u', createdAt: NOW }])
  await db.insert(channels).values([
    { id: 'yt', workspaceId: 'w', platform: 'youtube', externalId: 'UC1', displayName: 'JITI', createdAt: NOW, updatedAt: NOW },
    { id: 'fb', workspaceId: 'w', platform: 'facebook', externalId: 'P1', displayName: 'Page', createdAt: NOW, updatedAt: NOW },
    { id: 'ig', workspaceId: 'w', platform: 'instagram', externalId: 'I1', displayName: 'IG', createdAt: NOW, updatedAt: NOW },
  ])
  await db.insert(brands).values([
    { id: 'b', workspaceId: 'w', slug: 'jiti', name: 'JITI', timezone: 'Asia/Jakarta', createdAt: NOW, updatedAt: NOW },
    { id: 'kosong', workspaceId: 'w', slug: 'kosong', name: 'Kosong', timezone: 'Asia/Jakarta', createdAt: NOW, updatedAt: NOW },
  ])
  await db.insert(brandChannels).values([
    { brandId: 'b', channelId: 'yt', defaultTime: '07:00', position: 0, createdAt: NOW },
    { brandId: 'b', channelId: 'fb', defaultTime: '12:00', position: 1, createdAt: NOW },
    { brandId: 'b', channelId: 'ig', defaultTime: '19:00', position: 2, createdAt: NOW },
  ])
  const upload = (id: string, status: 'ready' | 'pending', checks: Record<string, unknown>) => ({
    id, workspaceId: 'w', createdBy: 'u', storageDriver: 'local', key: `w/${id}.mp4`, filename: 'a.mp4', contentType: 'video/mp4', sizeBytes: 1000, mode: 'local' as const, status,
    infoJson: JSON.stringify({ durationSec: 95.5 }), checksJson: JSON.stringify(checks), createdAt: NOW, expiresAt: NOW + 1,
  })
  await db.insert(uploads).values([
    upload('up', 'ready', { youtube: ok, instagram: ok, facebook: tooLong }),
    upload('up-semua-gagal', 'ready', { youtube: tooLong, instagram: tooLong, facebook: tooLong }),
    upload('up-belum', 'pending', {}),
    { ...upload('cover', 'ready', {}), key: 'w/c/cover.jpg', contentType: 'image/jpeg', filename: 'cover.jpg' },
  ])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

const base: ContentInput = { brandId: 'b', uploadId: 'up', title: 'Kenapa es batu bening?', text: 'Teks utama', status: 'scheduled', source: 'manual', createdBy: 'u' }

describe('membuat konten', () => {
  it('cover tersimpan di konten, dan video serta cover tidak bisa saling tertukar', async () => {
    const res = await createContent(db, 'w', { ...base, coverUploadId: 'cover', idempotencyKey: 'cover-1' }, NOW)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(content!.coverPath).toBe('w/c/cover.jpg')
    expect(await createContent(db, 'w', { ...base, uploadId: 'cover' }, NOW)).toMatchObject({ ok: false, fields: { uploadId: 'upload_not_ready' } })
    expect(await createContent(db, 'w', { ...base, coverUploadId: 'up' }, NOW)).toMatchObject({ ok: false, fields: { coverUploadId: 'cover_not_ready' } })
  })

  it('target dibuat per akun brand dengan jam default dan zona waktu brand, yang tidak lolos cek dilewati', async () => {
    const res = await createContent(db, 'w', { ...base, publishDate: '2026-11-10' }, NOW)
    expect(res).toMatchObject({ ok: true, duplicate: false, skipped: [{ channelId: 'fb', platform: 'facebook', reasons: [{ code: 'too_long' }] }] })
    if (!res.ok) return
    const list = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(list.map(t => [t.platform, t.format, t.status, t.scheduledAt]).sort()).toEqual([
      ['instagram', 'reels', 'scheduled', Date.UTC(2026, 10, 10, 12, 0)],
      ['youtube', 'short', 'scheduled', Date.UTC(2026, 10, 10, 0, 0)],
    ])
    const queued = await db.select().from(jobs)
    expect(queued.filter(j => res.targetIds.includes(j.targetId)).map(j => j.state)).toEqual(['queued', 'queued'])
    const [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(content).toMatchObject({ brandId: 'b', storageRef: 'local', videoPath: 'w/up.mp4', durationSec: 95.5, source: 'manual' })
    expect((await db.select().from(targetEvents)).filter(e => res.targetIds.includes(e.targetId)).map(e => e.event)).toEqual(['created', 'created'])
  })

  it('jam per akun bisa diganti dan akun bisa dimatikan, draft tidak membuat job', async () => {
    const res = await createContent(db, 'w', { ...base, status: 'draft', publishDate: '2026-11-11', channels: { yt: { time: '08:15' }, ig: { enabled: false } } }, NOW)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const list = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(list.map(t => [t.platform, t.status, t.scheduledAt])).toEqual([['youtube', 'draft', Date.UTC(2026, 10, 11, 1, 15)]])
    expect((await db.select().from(jobs)).some(j => j.targetId === list[0]!.id)).toBe(false)
  })

  it('tanpa tanggal berarti hari ini di zona waktu brand', async () => {
    const res = await createContent(db, 'w', { ...base, channels: { ig: { enabled: false } } }, NOW)
    if (!res.ok) throw new Error('gagal')
    const [t] = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(t!.scheduledAt).toBe(Date.UTC(2026, 10, 9, 0, 0))
  })

  it('idempotency key yang sama tidak membuat duplikat, termasuk saat bersamaan', async () => {
    const input = { ...base, source: 'api' as const, idempotencyKey: 'jiti-2026-11-12', publishDate: '2026-11-12' }
    const [a, b] = await Promise.all([createContent(db, 'w', input, NOW), createContent(db, 'w', input, NOW)])
    const again = await createContent(db, 'w', input, NOW)
    if (!a.ok || !b.ok || !again.ok) throw new Error('gagal')
    expect(new Set([a.contentId, b.contentId, again.contentId]).size).toBe(1)
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true])
    expect(again.duplicate).toBe(true)
    expect(await db.select().from(contents).where(eq(contents.idempotencyKey, 'jiti-2026-11-12'))).toHaveLength(1)
  })

  it('isian yang salah ditolak dengan kode per field', async () => {
    const res = await createContent(db, 'w', { ...base, title: '', uploadId: 'up-belum', publishDate: '2026-11-08', channels: { yt: { time: '25:00' } } }, NOW)
    expect(res).toEqual({ ok: false, status: 422, code: 'invalid_input', fields: { 'publishDate': 'date_in_past', 'uploadId': 'upload_not_ready', 'channels.yt': 'invalid_time' } })
    // The plan limit of 90 days runs from 9 Nov 2026 to 7 Feb 2027. Without a plan limit the default is 365 days.
    expect(await createContent(db, 'w', { ...base, publishDate: '2027-02-08' }, NOW, 90)).toMatchObject({ ok: false, fields: { publishDate: 'date_too_far' } })
    expect(await createContent(db, 'w', { ...base, publishDate: '2027-02-07' }, NOW, 90)).toMatchObject({ ok: true })
    expect(await createContent(db, 'w', { ...base, publishDate: '2027-11-10' }, NOW)).toMatchObject({ ok: false, fields: { publishDate: 'date_too_far' } })
    const noTitle = await createContent(db, 'w', { ...base, title: null }, NOW)
    expect(noTitle).toMatchObject({ ok: false, fields: { title: 'required' } })
    expect(await createContent(db, 'w', { ...base, text: '  ' }, NOW)).toMatchObject({ ok: false, fields: { text: 'required' } })
    // A per-platform caption replaces the main caption, but every target platform still needs a caption.
    const partial = await createContent(db, 'w', { ...base, text: null, platformText: { youtube: { caption: 'Deskripsi YT' } } }, NOW)
    expect(partial).toMatchObject({ ok: false, fields: { text: 'required' } })
    const full = await createContent(db, 'w', { ...base, text: null, platformText: { youtube: { caption: 'YT' }, instagram: { caption: 'IG' } }, idempotencyKey: 'cap-per-platform' }, NOW)
    expect(full).toMatchObject({ ok: true })
  })

  it('brand lain tim, brand tanpa akun, dan video yang tidak lolos di mana pun ditolak', async () => {
    expect(await createContent(db, 'w2', base, NOW)).toMatchObject({ ok: false, status: 404, code: 'brand_not_found' })
    expect(await createContent(db, 'w', { ...base, brandId: 'kosong' }, NOW)).toMatchObject({ ok: false, code: 'brand_no_channels' })
    expect(await createContent(db, 'w', { ...base, uploadId: 'up-semua-gagal' }, NOW)).toMatchObject({ ok: false, code: 'no_platform_accepts' })
  })
})

describe('pengaturan TikTok', () => {
  beforeAll(async () => {
    await db.insert(channels).values({ id: 'tt', workspaceId: 'w', platform: 'tiktok', externalId: 'open1', displayName: 'TT', createdAt: NOW, updatedAt: NOW })
    await db.insert(brands).values({ id: 'bt', workspaceId: 'w', slug: 'tt', name: 'TT', timezone: 'Asia/Jakarta', createdAt: NOW, updatedAt: NOW })
    await db.insert(brandChannels).values([
      { brandId: 'bt', channelId: 'tt', defaultTime: '19:00', position: 0, createdAt: NOW },
      { brandId: 'bt', channelId: 'ig', defaultTime: '19:00', position: 1, createdAt: NOW },
    ])
    await db.insert(uploads).values({
      id: 'up-tt', workspaceId: 'w', createdBy: 'u', storageDriver: 'local', key: 'w/up-tt.mp4', filename: 'a.mp4', contentType: 'video/mp4', sizeBytes: 1000, mode: 'local', status: 'ready',
      infoJson: JSON.stringify({ durationSec: 20 }), checksJson: JSON.stringify({ tiktok: ok, instagram: ok }), createdAt: NOW, expiresAt: NOW + 1,
    })
  })
  const tt: ContentInput = { ...base, brandId: 'bt', uploadId: 'up-tt', publishDate: '2026-11-10', tiktokDirect: true }

  it('Direct Post dari form wajib memilih privasi, pilihan disimpan bersama caption TikTok', async () => {
    expect(await createContent(db, 'w', tt, NOW)).toMatchObject({ ok: false, fields: { 'tiktok.privacy': 'required' } })
    expect(await createContent(db, 'w', { ...tt, tiktok: { privacy: 'PUBLIC' as never } }, NOW)).toMatchObject({ ok: false, fields: { 'tiktok.privacy': 'invalid' } })
    expect(await createContent(db, 'w', { ...tt, tiktok: { privacy: 'SELF_ONLY', brandContent: true } }, NOW)).toMatchObject({ ok: false, fields: { 'tiktok.privacy': 'branded_private' } })
    const res = await createContent(db, 'w', { ...tt, platformText: { tiktok: { caption: 'Khusus TT' } }, tiktok: { privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: false } }, NOW)
    if (!res.ok) throw new Error('gagal')
    const [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(JSON.parse(content!.platformJson!)).toEqual({ tiktok: { caption: 'Khusus TT', privacy: 'PUBLIC_TO_EVERYONE', allowComment: true } })
  })

  it('dari API tanpa privasi: target TikTok jadi draft tanpa job, platform lain tetap terjadwal', async () => {
    const res = await createContent(db, 'w', { ...tt, source: 'api', idempotencyKey: 'tt-api-1' }, NOW)
    if (!res.ok) throw new Error('gagal')
    const list = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(Object.fromEntries(list.map(t => [t.platform, t.status]))).toEqual({ tiktok: 'draft', instagram: 'scheduled' })
    const queued = (await db.select().from(jobs)).filter(j => res.targetIds.includes(j.targetId))
    expect(queued.map(j => j.targetId)).toEqual([list.find(t => t.platform === 'instagram')!.id])
  })

  it('mode inbox tidak butuh privasi', async () => {
    expect(await createContent(db, 'w', { ...tt, tiktokDirect: false }, NOW)).toMatchObject({ ok: true })
  })
})

describe('mengedit teks konten', () => {
  const make = async (key: string) => {
    const res = await createContent(db, 'w', { ...base, publishDate: '2026-11-10', idempotencyKey: key }, NOW)
    if (!res.ok) throw new Error('gagal')
    return res
  }

  it('teks, hashtag, dan teks per platform diganti, riwayat mencatat edit', async () => {
    const res = await make('edit-1')
    expect(await updateContent(db, 'w', res.contentId, { title: 'Judul baru', text: 'Caption baru', hashtags: '#baru', platformText: { instagram: { caption: 'IG baru' } }, createdBy: 'u' }, NOW)).toEqual({ ok: true })
    const [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(content).toMatchObject({ title: 'Judul baru', text: 'Caption baru', hashtags: '#baru', platformJson: JSON.stringify({ instagram: { caption: 'IG baru' } }) })
    const events = (await db.select().from(targetEvents)).filter(e => res.targetIds.includes(e.targetId) && e.event === 'edited')
    expect(events).toHaveLength(2)
    expect(JSON.parse(events[0]!.toJson!)).toEqual({ fields: ['title', 'text', 'hashtags', 'platformText'] })
  })

  it('aturan wajib sama dengan saat membuat', async () => {
    const res = await make('edit-2')
    expect(await updateContent(db, 'w', res.contentId, { title: '', text: '', createdBy: 'u' }, NOW)).toMatchObject({ ok: false, status: 422, fields: { title: 'required', text: 'required' } })
    expect(await updateContent(db, 'w2', res.contentId, { title: 'x', text: 'y', createdBy: 'u' }, NOW)).toMatchObject({ ok: false, status: 404 })
  })

  it('terkunci setelah salah satu akun mulai dikirimi', async () => {
    const res = await make('edit-3')
    await db.update(targets).set({ status: 'publishing' }).where(eq(targets.id, res.targetIds[0]!))
    expect(await updateContent(db, 'w', res.contentId, { title: 'x', text: 'y', createdBy: 'u' }, NOW)).toMatchObject({ ok: false, status: 409, code: 'content_locked' })
  })

  it('pengaturan TikTok dipertahankan kalau tidak dikirim, dan privasi tetap wajib di Direct Post', async () => {
    const res = await createContent(db, 'w', { ...base, brandId: 'bt', uploadId: 'up-tt', publishDate: '2026-11-10', tiktokDirect: true, tiktok: { privacy: 'SELF_ONLY', allowComment: true }, idempotencyKey: 'edit-tt' }, NOW)
    if (!res.ok) throw new Error('gagal')
    expect(await updateContent(db, 'w', res.contentId, { title: 'T', text: 'Baru', tiktokDirect: true, createdBy: 'u' }, NOW)).toEqual({ ok: true })
    let [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(JSON.parse(content!.platformJson!)).toEqual({ tiktok: { privacy: 'SELF_ONLY', allowComment: true } })
    expect(await updateContent(db, 'w', res.contentId, { title: 'T', text: 'Baru', tiktok: {}, tiktokDirect: true, createdBy: 'u' }, NOW)).toMatchObject({ ok: false, fields: { 'tiktok.privacy': 'required' } })
    expect(await updateContent(db, 'w', res.contentId, { title: 'T', text: 'Baru', tiktok: { privacy: 'FOLLOWER_OF_CREATOR' }, platformText: { tiktok: { caption: 'Cap TT' } }, tiktokDirect: true, createdBy: 'u' }, NOW)).toEqual({ ok: true });
    [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(JSON.parse(content!.platformJson!)).toEqual({ tiktok: { caption: 'Cap TT', privacy: 'FOLLOWER_OF_CREATOR' } })
  })
})

describe('teks khusus per akun', () => {
  it('judul dan caption akun disimpan di target, dan menggantikan teks utama sebagai syarat wajib', async () => {
    // No main title is fine for YouTube, because the YouTube account has its own title.
    const res = await createContent(db, 'w', { ...base, title: null, publishDate: '2026-11-12', idempotencyKey: 'akun-1', channels: { yt: { title: 'Judul JITI', caption: 'Deskripsi JITI' }, ig: { caption: '  ' } } }, NOW)
    if (!res.ok) throw new Error(JSON.stringify(res))
    const rows = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    const text = Object.fromEntries(rows.map(r => [r.channelId, r.textJson]))
    expect(text.yt).toBe(JSON.stringify({ title: 'Judul JITI', caption: 'Deskripsi JITI' }))
    expect(text.ig).toBeNull()
  })

  it('akun YouTube tanpa judul sendiri tetap butuh judul utama, teks akun terlalu panjang ditolak', async () => {
    expect(await createContent(db, 'w', { ...base, title: null, channels: { yt: { caption: 'Deskripsi' } } }, NOW)).toMatchObject({ ok: false, fields: { title: 'required' } })
    expect(await createContent(db, 'w', { ...base, channels: { ig: { caption: 'x'.repeat(2201) } } }, NOW)).toMatchObject({ ok: false, fields: { 'channels.ig.caption': 'too_long_text' } })
  })

  it('edit teks per akun lewat id target, target yang tidak disebut tetap, null menghapus', async () => {
    const res = await createContent(db, 'w', { ...base, publishDate: '2026-11-12', idempotencyKey: 'akun-2', channels: { yt: { title: 'Lama' }, ig: { caption: 'IG lama' } } }, NOW)
    if (!res.ok) throw new Error('gagal')
    const rows = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    const yt = rows.find(r => r.channelId === 'yt')!
    const ig = rows.find(r => r.channelId === 'ig')!
    expect(await updateContent(db, 'w', res.contentId, { ...base, targets: { [yt.id]: { title: 'Baru' } } }, NOW)).toEqual({ ok: true })
    expect(await updateContent(db, 'w', res.contentId, { ...base, targets: { [ig.id]: null } }, NOW)).toEqual({ ok: true })
    const after = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(after.find(r => r.id === yt.id)!.textJson).toBe(JSON.stringify({ title: 'Baru' }))
    expect(after.find(r => r.id === ig.id)!.textJson).toBeNull()
  })
})

describe('draft cukup berisi video', () => {
  it('draft boleh tanpa judul dan caption, terjadwal tetap wajib', async () => {
    const draft = await createContent(db, 'w', { ...base, title: null, text: null, status: 'draft', publishDate: '2026-11-12', idempotencyKey: 'draft-kosong' }, NOW)
    expect(draft).toMatchObject({ ok: true })
    expect(await createContent(db, 'w', { ...base, title: null, text: null }, NOW)).toMatchObject({ ok: false, fields: { title: 'required', text: 'required' } })
    if (!draft.ok) return
    // Editing a draft's text may also leave it empty.
    expect(await updateContent(db, 'w', draft.contentId, { title: null, text: null, createdBy: 'u' }, NOW)).toEqual({ ok: true })
  })
})

describe('dry run', () => {
  it('menjalankan validasi yang sama dan mengembalikan rencana target tanpa menyimpan apa pun', async () => {
    const before = (await db.select().from(contents)).length
    const res = await createContent(db, 'w', { ...base, publishDate: '2026-11-11', idempotencyKey: 'dry-1', dryRun: true }, NOW)
    expect(res).toMatchObject({ ok: true, contentId: '', targetIds: [], skipped: [{ platform: 'facebook' }] })
    if (!res.ok) return
    expect(res.planned?.map(p => [p.platform, p.scheduledAt, p.status])).toEqual([
      ['youtube', Date.UTC(2026, 10, 11, 0, 0), 'scheduled'],
      ['instagram', Date.UTC(2026, 10, 11, 12, 0), 'scheduled'],
    ])
    expect((await db.select().from(contents)).length).toBe(before)
    // The same key is still free for a real ingest.
    expect(await createContent(db, 'w', { ...base, publishDate: '2026-11-11', idempotencyKey: 'dry-1' }, NOW)).toMatchObject({ ok: true, duplicate: false })
    // Errors are still reported as usual.
    expect(await createContent(db, 'w', { ...base, title: null, dryRun: true }, NOW)).toMatchObject({ ok: false, fields: { title: 'required' } })
  })
})

describe('postingan foto', () => {
  const photo = (id: string, width: number, height: number) => ({
    id, workspaceId: 'w', createdBy: 'u', storageDriver: id === 'p-disk' ? 'local' : 'r2', key: `w/p/${id}.jpg`, filename: 'photo.jpg', contentType: 'image/jpeg', sizeBytes: 200_000, mode: 'single' as const, status: 'ready' as const,
    infoJson: JSON.stringify({ width, height }), createdAt: NOW, expiresAt: NOW,
  })
  beforeAll(async () => {
    await db.insert(uploads).values([photo('p-45', 1080, 1350), photo('p-916', 1080, 1920), photo('p-916-ig', 1080, 1350), photo('p-sq', 1080, 1080), photo('p-disk', 1080, 1350)])
  })
  const photoBase = { ...base, uploadId: null, title: null, text: 'Fakta es batu #ohkokbisa', publishDate: '2026-11-12' }

  it('carousel ke Instagram dan Facebook, YouTube dilewati karena belum mendukung foto', async () => {
    const res = await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'p-45' }, { uploadId: 'p-916', igUploadId: 'p-916-ig', fit: 'crop' }] }, NOW)
    expect(res).toMatchObject({ ok: true, skipped: [{ platform: 'youtube', reasons: [{ code: 'photo_unsupported' }] }] })
    if (!res.ok) return
    const [content] = await db.select().from(contents).where(eq(contents.id, res.contentId))
    expect(content).toMatchObject({ kind: 'carousel', videoPath: null, storageRef: 'r2' })
    const items = JSON.parse(content!.mediaJson!)
    expect(items.map((i: { key: string, fit: string, ig: { key: string } }) => [i.key, i.fit, i.ig.key])).toEqual([
      ['w/p/p-45.jpg', 'original', 'w/p/p-45.jpg'],
      ['w/p/p-916.jpg', 'crop', 'w/p/p-916-ig.jpg'],
    ])
    const list = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(list.map(t => [t.platform, t.format]).sort()).toEqual([['facebook', 'feed'], ['instagram', 'carousel']])
  })

  it('foto 9:16 tanpa versi Instagram, atau dilewati, hanya tayang di Facebook', async () => {
    const tall = await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'p-916' }] }, NOW)
    expect(tall).toMatchObject({ ok: true, skipped: expect.arrayContaining([{ channelId: 'ig', platform: 'instagram', reasons: [{ code: 'photo_ratio' }] }]) })
    const skip = await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'p-sq', fit: 'skip' }] }, NOW)
    expect(skip).toMatchObject({ ok: true, skipped: expect.arrayContaining([{ channelId: 'ig', platform: 'instagram', reasons: [{ code: 'instagram_skipped' }] }]) })
    if (!skip.ok) return
    const [content] = await db.select().from(contents).where(eq(contents.id, skip.contentId))
    expect(content).toMatchObject({ kind: 'photo' })
  })

  it('foto di disk server tidak dikirim ke Instagram, karena Instagram mengunduh dari URL', async () => {
    const res = await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'p-disk' }] }, NOW)
    expect(res).toMatchObject({ ok: true, skipped: expect.arrayContaining([{ channelId: 'ig', platform: 'instagram', reasons: [{ code: 'photo_needs_public_url' }] }]) })
    // Posmed is publicly reachable: server disk photos are sent to Instagram through a signed URL.
    const open = await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'p-disk' }], publicMedia: true }, NOW)
    expect(open).toMatchObject({ ok: true, skipped: [{ platform: 'youtube' }] })
  })

  it('foto yang belum ada, video sebagai foto, dan lebih dari 10 foto ditolak', async () => {
    expect(await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'tidak-ada' }] }, NOW)).toMatchObject({ ok: false, fields: { 'photos.0': 'photo_not_ready' } })
    expect(await createContent(db, 'w', { ...photoBase, photos: [{ uploadId: 'up' }] }, NOW)).toMatchObject({ ok: false, fields: { 'photos.0': 'photo_not_ready' } })
    expect(await createContent(db, 'w', { ...photoBase, photos: Array.from({ length: 11 }, () => ({ uploadId: 'p-45' })) }, NOW)).toMatchObject({ ok: false, fields: { photos: 'too_many_photos' } })
  })
})

describe('Instagram Story', () => {
  it('akun Instagram jadi Story tanpa caption wajib, selain Instagram, carousel, dan video lebih dari 60 detik ditolak', async () => {
    await db.insert(uploads).values({ id: 'up-30', workspaceId: 'w', createdBy: 'u', storageDriver: 'local', key: 'w/up-30.mp4', filename: 'a.mp4', contentType: 'video/mp4', sizeBytes: 1000, mode: 'local', status: 'ready', infoJson: JSON.stringify({ durationSec: 30 }), checksJson: JSON.stringify({ youtube: ok, instagram: ok, facebook: ok }), createdAt: NOW, expiresAt: NOW + 1 })
    expect(await createContent(db, 'w', { ...base, channels: { ig: { format: 'story' } } }, NOW)).toMatchObject({ ok: false, fields: { 'channels.ig.format': 'story_too_long' } })
    const res = await createContent(db, 'w', { ...base, title: 'Judul', text: null, publishDate: '2026-11-13', channels: { yt: { enabled: false }, fb: { enabled: false }, ig: { format: 'story' } }, uploadId: 'up-30' }, NOW)
    expect(res).toMatchObject({ ok: true })
    if (!res.ok) return
    const list = await db.select().from(targets).where(eq(targets.contentId, res.contentId))
    expect(list.map(t => [t.platform, t.format])).toEqual([['instagram', 'story']])
    expect(await createContent(db, 'w', { ...base, channels: { yt: { format: 'story' } } }, NOW)).toMatchObject({ ok: false, fields: { 'channels.yt.format': 'story_instagram_only' } })
    expect(await createContent(db, 'w', { ...base, uploadId: null, title: null, photos: [{ uploadId: 'p-45' }, { uploadId: 'p-sq' }], channels: { ig: { format: 'story' } } }, NOW)).toMatchObject({ ok: false, fields: { 'channels.ig.format': 'story_single_only' } })
  })
})
