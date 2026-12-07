// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStorage } from '../../server/storage'
import type { StorageDriver } from '../../server/storage/types'
import { facebookAdapter, metaPublishError, reelDescription, type FacebookDeps, type FetchLike } from '../../server/publishing/facebook'
import type { PublishContext } from '../../server/publishing/types'

const root = mkdtempSync(join(tmpdir(), 'posmed-fb-'))
let storage: StorageDriver
const SIZE = 300 * 1024
const video = new Uint8Array(SIZE).map((_, i) => i % 241)
const NOW = Date.UTC(2026, 10, 10, 0, 0)
const MIN = 60_000

beforeAll(async () => {
  storage = getStorage({ driver: 'local', root })
  await storage.put('ws/video.mp4', video)
  await storage.put('ws/cover.jpg', new Uint8Array([0xFF, 0xD8, 1, 2, 3]))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

// Fake Facebook: video_reels start and finish, rupload with offset, video status, and thumbnails.
function fakeFacebook() {
  const s = {
    starts: 0,
    received: Buffer.alloc(0),
    uploads: [] as { offset: number, fileSize: number, auth: string | null }[],
    // One upload can be made to drop after part of the bytes have arrived.
    cutUploadAfter: null as number | null,
    finishes: [] as Record<string, string>[],
    finishFail: [] as (() => Response)[],
    thumbs: 0,
    thumbStatus: 200,
    // How many status checks before publishing finishes.
    publishAfter: 1,
    statusCalls: 0,
    processingError: null as string | null,
    // Page video (over 90 seconds): the chunks Facebook asks for, bytes received, and finish.
    pageChunk: 120 * 1024,
    pageReceived: Buffer.alloc(0),
    pageTransfers: [] as number[],
    pageFinishes: [] as Record<string, string>[],
    failTransfer: 0,
  }
  const fetchImpl: FetchLike = async (url, init) => {
    const u = new URL(url)
    if (u.hostname === 'rupload.facebook.com') {
      const headers = new Headers(init.headers)
      const offset = Number(headers.get('offset'))
      s.uploads.push({ offset, fileSize: Number(headers.get('file_size')), auth: headers.get('authorization') })
      expect(offset).toBe(s.received.length)
      const body = Buffer.from(await new Response(init.body as BodyInit).arrayBuffer())
      expect(body.length).toBe(Number(headers.get('content-length')))
      if (s.cutUploadAfter !== null) {
        s.received = Buffer.concat([s.received, body.subarray(0, s.cutUploadAfter)])
        s.cutUploadAfter = null
        throw new TypeError('fetch failed')
      }
      s.received = Buffer.concat([s.received, body])
      return Response.json({ success: true })
    }
    const path = u.pathname.replace(/^\/v\d+\.\d+\//, '')
    if (u.hostname === 'graph-video.facebook.com' && path === 'page1/videos') {
      if (init.body instanceof FormData) {
        const start = Number(init.body.get('start_offset'))
        s.pageTransfers.push(start)
        if (s.failTransfer > 0) {
          s.failTransfer--
          throw new TypeError('fetch failed')
        }
        expect(start).toBe(s.pageReceived.length)
        const chunk = Buffer.from(await (init.body.get('video_file_chunk') as Blob).arrayBuffer())
        s.pageReceived = Buffer.concat([s.pageReceived, chunk])
        const next = s.pageReceived.length
        return Response.json({ start_offset: String(next), end_offset: String(Math.min(SIZE, next + s.pageChunk)) })
      }
      const p = Object.fromEntries(new URLSearchParams(String(init.body)))
      if (p.upload_phase === 'start') {
        s.starts++
        expect(p.file_size).toBe(String(SIZE))
        return Response.json({ video_id: 'v2', upload_session_id: 'sess1', start_offset: '0', end_offset: String(s.pageChunk) })
      }
      s.pageFinishes.push(p)
      return Response.json({ success: true })
    }
    if (path === 'v2' && init.method === 'GET') {
      return Response.json({ status: { video_status: s.pageFinishes.length ? 'ready' : 'processing', uploading_phase: { status: 'complete' }, processing_phase: { status: 'complete' } } })
    }
    if (path === 'page1/video_reels') {
      const p = Object.fromEntries(new URLSearchParams(String(init.body)))
      if (p.upload_phase === 'start') {
        s.starts++
        return Response.json({ video_id: 'v1', upload_url: 'https://rupload.facebook.com/video-upload/v27.0/v1' })
      }
      const injected = s.finishFail.shift()
      if (injected) return injected()
      s.finishes.push(p)
      return Response.json({ success: true, post_id: 'post1' })
    }
    if (path === 'v1' && init.method === 'GET') {
      s.statusCalls++
      const done = s.finishes.length > 0 && s.statusCalls > s.publishAfter
      return Response.json({ status: {
        video_status: s.processingError ? 'error' : done ? 'ready' : 'processing',
        uploading_phase: { status: s.received.length === SIZE ? 'complete' : 'in_progress', bytes_transferred: s.received.length },
        processing_phase: { status: 'in_progress', ...(s.processingError ? { error: { message: s.processingError } } : {}) },
        publishing_phase: { status: done ? 'complete' : 'not_started' },
      } })
    }
    if (path === 'v1/thumbnails') {
      s.thumbs++
      expect(init.body).toBeInstanceOf(FormData)
      return s.thumbStatus === 200 ? Response.json({ success: true }) : Response.json({ error: { message: 'Invalid image', code: 100 } }, { status: s.thumbStatus })
    }
    return Response.json({ error: { message: `rute tidak dikenal ${path}`, code: 100 } }, { status: 400 })
  }
  return { s, fetchImpl }
}

function setup(over: Partial<FacebookDeps> = {}) {
  const fb = fakeFacebook()
  const deps: FacebookDeps = { fetch: fb.fetchImpl, pageToken: async () => 'page-token', storage: async () => storage, nextSlot: async () => null, ...over }
  return { fb, adapter: facebookAdapter(deps) }
}

function runner(scheduledAt: number, extra: Record<string, unknown> = {}) {
  let checkpoint: Record<string, unknown> | null = null
  const ctx = (now: number): PublishContext => ({
    target: { id: 't1', workspaceId: 'w', scheduledAt, platform: 'facebook' } as PublishContext['target'],
    content: { id: 'c1', title: 'Judul', text: 'Teks utama', hashtags: '#reels', videoPath: 'ws/video.mp4', videoBytes: SIZE, durationSec: 15, mime: 'video/mp4', platformJson: null, ...extra } as PublishContext['content'],
    channel: { id: 'fb', externalId: 'page1' } as PublishContext['channel'],
    checkpoint,
    attempt: 1,
    now,
    saveCheckpoint: async (cp) => {
      checkpoint = cp
    },
  })
  return {
    step: async (adapter: ReturnType<typeof facebookAdapter>, now = NOW) => {
      const res = await adapter.step(ctx(now))
      if (res.kind === 'continue') checkpoint = res.checkpoint
      return res
    },
    get checkpoint() {
      return checkpoint
    },
  }
}

describe('adapter Facebook Reels', () => {
  it('jadwal masih jauh: SCHEDULED dengan jam tayang, Facebook yang menerbitkan', async () => {
    const { fb, adapter } = setup()
    const at = NOW + 30 * MIN
    const run = runner(at)
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 30_000 })
    expect(fb.s.received.equals(Buffer.from(video))).toBe(true)
    expect(fb.s.uploads[0]).toMatchObject({ offset: 0, fileSize: SIZE, auth: 'OAuth page-token' })
    expect(fb.s.finishes[0]).toMatchObject({ upload_phase: 'finish', video_id: 'v1', video_state: 'SCHEDULED', scheduled_publish_time: String(at / 1000), description: 'Teks utama\n\n#reels' })
    expect(await run.step(adapter)).toEqual({ kind: 'published', postId: 'v1', postUrl: 'https://www.facebook.com/reel/v1', publishedAt: at })
    expect(fb.s.starts).toBe(1)
  })

  it('jadwal kurang dari 15 menit lagi: menunggu jamnya lalu PUBLISHED', async () => {
    const { fb, adapter } = setup()
    const at = NOW + 8 * MIN
    const run = runner(at)
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 8 * MIN })
    expect(fb.s.finishes).toHaveLength(0)
    expect(await run.step(adapter, at)).toMatchObject({ kind: 'continue' })
    expect(fb.s.finishes[0]).toMatchObject({ video_state: 'PUBLISHED' })
    expect(fb.s.finishes[0]!.scheduled_publish_time).toBeUndefined()
    const done = await run.step(adapter, at + MIN)
    expect(done).toMatchObject({ kind: 'published', postId: 'v1' })
    expect(done).not.toHaveProperty('publishedAt')
  })

  it('upload putus di tengah: dilanjutkan dari byte yang sudah diterima, tanpa video baru', async () => {
    const { fb, adapter } = setup()
    fb.s.cutUploadAfter = 100 * 1024
    const run = runner(NOW + 30 * MIN)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'facebook_unreachable', permanent: false })
    expect(run.checkpoint).toMatchObject({ videoId: 'v1' })
    await run.step(adapter)
    expect(fb.s.uploads.map(u => u.offset)).toEqual([0, 100 * 1024])
    expect(fb.s.received.equals(Buffer.from(video))).toBe(true)
    expect(fb.s.starts).toBe(1)
  })

  it('finish yang jawabannya hilang tidak dikirim ulang, sehingga tidak tayang dobel', async () => {
    const { fb, adapter } = setup()
    fb.s.finishFail.push(() => {
      throw new TypeError('fetch failed')
    })
    const run = runner(NOW + 30 * MIN)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'facebook_unreachable' })
    // The fake never actually got this finish, but the adapter must not guess: it still doesn't retry.
    expect(run.checkpoint).toMatchObject({ finished: 'SCHEDULED' })
    await run.step(adapter)
    expect(fb.s.finishes).toHaveLength(0)
  })

  it('finish ditolak dengan pasti boleh dicoba lagi', async () => {
    const { fb, adapter } = setup()
    fb.s.finishFail.push(() => Response.json({ error: { message: 'Service unavailable', code: 2, is_transient: true } }, { status: 503 }))
    const run = runner(NOW + 30 * MIN)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'facebook_temporary', permanent: false })
    expect(run.checkpoint).not.toHaveProperty('finished')
    await run.step(adapter)
    expect(fb.s.finishes).toHaveLength(1)
    expect(fb.s.uploads).toHaveLength(1)
  })

  it('cover dipasang sebelum finish, ditolak hanya jadi peringatan', async () => {
    const { fb, adapter } = setup()
    fb.s.thumbStatus = 400
    const run = runner(NOW + 30 * MIN, { coverPath: 'ws/cover.jpg' })
    await run.step(adapter)
    expect(fb.s.thumbs).toBe(1)
    const done = await run.step(adapter)
    expect(done).toMatchObject({ kind: 'published', warning: { code: 'facebook_thumbnail_failed' } })
  })

  it('batas 30 Reels per 24 jam penuh: ditunda sampai slot berikutnya tanpa upload', async () => {
    const slot = NOW + 3 * 60 * MIN
    const { fb, adapter } = setup({ nextSlot: async () => slot })
    const res = await runner(NOW + 30 * MIN).step(adapter)
    expect(res).toMatchObject({ kind: 'continue', delayMs: slot - NOW + MIN, notice: { code: 'facebook_limit_deferred' } })
    expect(fb.s.starts).toBe(0)
  })

  it('video di atas 90 detik lewat /videos per potongan, dijadwalkan dengan published=false', async () => {
    const { fb, adapter } = setup()
    const at = NOW + 30 * MIN
    const run = runner(at, { durationSec: 120 })
    const done = await run.step(adapter)
    expect(fb.s.pageTransfers).toEqual([0, 120 * 1024, 240 * 1024])
    expect(fb.s.pageReceived.equals(Buffer.from(video))).toBe(true)
    expect(fb.s.pageFinishes[0]).toMatchObject({ upload_phase: 'finish', upload_session_id: 'sess1', title: 'Judul', published: 'false', scheduled_publish_time: String(at / 1000) })
    expect(done).toEqual({ kind: 'published', postId: 'v2', postUrl: 'https://www.facebook.com/page1/videos/v2', publishedAt: at })
    expect(fb.s.starts).toBe(1)
  })

  it('potongan video Page yang putus dikirim ulang dari offset terakhir', async () => {
    const { fb, adapter } = setup()
    fb.s.failTransfer = 1
    const run = runner(NOW + 30 * MIN, { durationSec: 120 })
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'facebook_unreachable' })
    await run.step(adapter)
    expect(fb.s.pageTransfers).toEqual([0, 0, 120 * 1024, 240 * 1024])
    expect(fb.s.pageReceived.equals(Buffer.from(video))).toBe(true)
    expect(fb.s.starts).toBe(1)
  })

  it('gagal diproses Facebook jadi error permanen', async () => {
    const { fb, adapter } = setup()
    fb.s.processingError = 'Video format not supported'
    await expect(runner(NOW + 30 * MIN).step(adapter)).rejects.toMatchObject({ code: 'facebook_processing_failed', permanent: true })
  })

  it('pemetaan error Graph API', () => {
    expect(metaPublishError(400, { error: { code: 190, message: 'expired' } })).toMatchObject({ code: 'channel_reauth_required', permanent: true })
    expect(metaPublishError(400, { error: { code: 4, message: 'limit' } })).toMatchObject({ code: 'facebook_rate_limited', permanent: false })
    expect(metaPublishError(500, null)).toMatchObject({ code: 'facebook_temporary', permanent: false })
    expect(metaPublishError(400, { error: { code: 100, message: 'Invalid parameter' } })).toMatchObject({ code: 'facebook_error', permanent: true })
  })

  it('caption memakai teks khusus Facebook kalau ada', () => {
    expect(reelDescription({ text: 'A', hashtags: '#b', platformJson: JSON.stringify({ facebook: { caption: 'Khusus FB' } }) } as PublishContext['content'])).toBe('Khusus FB')
  })
})

describe('adapter Facebook foto', () => {
  // Fake Facebook for photos: unpublished /photos, /feed with attached_media, and the Page's post list.
  function fakePhotos() {
    const s = { photos: [] as { published: string | null, size: number }[], feeds: [] as Record<string, string>[], posts: [] as { id: string, created_time: string }[], feedFail: false }
    const fetchImpl: FetchLike = async (url, init) => {
      const u = new URL(url)
      const path = u.pathname.replace(/^\/v\d+\.\d+\//, '')
      if (path === 'page1/photos') {
        const body = init.body as FormData
        s.photos.push({ published: String(body.get('published')), size: (body.get('source') as Blob).size })
        return Response.json({ id: `ph${s.photos.length}` })
      }
      if (path === 'page1/feed' && init.method === 'POST') {
        s.feeds.push(Object.fromEntries(new URLSearchParams(String(init.body))))
        if (s.feedFail) {
          s.feedFail = false
          s.posts.push({ id: 'page1_99', created_time: new Date(NOW).toISOString() })
          throw new TypeError('fetch failed')
        }
        return Response.json({ id: 'page1_42' })
      }
      if (path === 'page1/feed') return Response.json({ data: s.posts })
      return Response.json({ error: { message: `rute tidak dikenal ${path}`, code: 100 } }, { status: 400 })
    }
    return { s, fetchImpl }
  }
  const item = (key: string) => ({ key, width: 1080, height: 1920, bytes: 5, fit: 'skip', ig: null })

  beforeAll(async () => {
    await storage.put('ws/p1.jpg', new Uint8Array([0xFF, 0xD8, 1, 2, 3]))
    await storage.put('ws/p2.jpg', new Uint8Array([0xFF, 0xD8, 4, 5, 6, 7]))
  })

  it('foto diunggah tanpa diterbitkan dari disk, lalu satu post feed di jam tayang', async () => {
    const fake = fakePhotos()
    const { adapter } = setup({ fetch: fake.fetchImpl })
    const at = NOW + 20 * MIN
    const run = runner(at, { kind: 'carousel', videoPath: null, mediaJson: JSON.stringify([item('ws/p1.jpg'), item('ws/p2.jpg')]) })
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 20 * MIN })
    expect(fake.s.photos).toEqual([{ published: 'false', size: 5 }, { published: 'false', size: 6 }])
    expect(fake.s.feeds).toHaveLength(0)
    expect(await run.step(adapter, at)).toEqual({ kind: 'published', postId: 'page1_42', postUrl: 'https://www.facebook.com/page1_42' })
    expect(fake.s.feeds[0]).toMatchObject({ 'message': 'Teks utama\n\n#reels', 'attached_media[0]': '{"media_fbid":"ph1"}', 'attached_media[1]': '{"media_fbid":"ph2"}' })
    expect(fake.s.photos).toHaveLength(2)
  })

  it('jawaban post hilang: post terbaru di Page dipakai, tidak dikirim dua kali', async () => {
    const fake = fakePhotos()
    fake.s.feedFail = true
    const { adapter } = setup({ fetch: fake.fetchImpl })
    const run = runner(NOW, { kind: 'photo', videoPath: null, mediaJson: JSON.stringify([item('ws/p1.jpg')]) })
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'facebook_unreachable' })
    expect(await run.step(adapter, NOW + MIN)).toMatchObject({ kind: 'published', postId: 'page1_99' })
    expect(fake.s.feeds).toHaveLength(1)
  })
})
