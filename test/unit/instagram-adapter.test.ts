// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStorage } from '../../server/storage'
import type { StorageDriver } from '../../server/storage/types'
import { instagramAdapter, reelCaption, type FetchLike, type InstagramDeps } from '../../server/publishing/instagram'
import type { PublishContext } from '../../server/publishing/types'

const root = mkdtempSync(join(tmpdir(), 'posmed-ig-'))
let local: StorageDriver
const SIZE = 200 * 1024
const video = new Uint8Array(SIZE).map((_, i) => i % 239)
const NOW = Date.UTC(2026, 10, 10, 0, 0)
const MIN = 60_000

beforeAll(async () => {
  local = getStorage({ driver: 'local', root })
  await local.put('ws/video.mp4', video)
  await local.put('ws/cover.jpg', new Uint8Array([0xFF, 0xD8, 1, 2, 3]))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

// Fake Instagram: publish limit, resumable container, rupload, status_code, media_publish, permalink.
function fakeInstagram() {
  const s = {
    usage: 0,
    containers: [] as { id: string, params: Record<string, string>, data: Buffer, status: string }[],
    // Statuses reported in order before FINISHED.
    statuses: [] as string[],
    failUpload: 0,
    publishFail: [] as (() => Response)[],
    publishes: 0,
    // Media already on the account, for finding a publish whose response got lost.
    media: [] as { id: string, timestamp: string }[],
  }
  const fetchImpl: FetchLike = async (url, init) => {
    const u = new URL(url)
    if (u.hostname === 'rupload.facebook.com') {
      const c = s.containers.find(x => u.pathname.endsWith(`/${x.id}`))!
      const headers = new Headers(init.headers)
      expect(headers.get('authorization')).toBe('OAuth ig-token')
      expect(headers.get('offset')).toBe('0')
      if (s.failUpload > 0) {
        s.failUpload--
        throw new TypeError('fetch failed')
      }
      c.data = Buffer.from(await new Response(init.body as BodyInit).arrayBuffer())
      expect(c.data.length).toBe(Number(headers.get('file_size')))
      return Response.json({ success: true, message: 'Upload Successful.' })
    }
    const path = u.pathname.replace(/^\/v\d+\.\d+\//, '')
    if (path === 'ig1/content_publishing_limit') return Response.json({ data: [{ quota_usage: s.usage, config: { quota_total: 100, quota_duration: 86400 } }] })
    if (path === 'ig1/media' && init.method === 'POST') {
      const id = `c${s.containers.length + 1}`
      s.containers.push({ id, params: Object.fromEntries(new URLSearchParams(String(init.body))), data: Buffer.alloc(0), status: 'IN_PROGRESS' })
      return Response.json({ id, uri: `https://rupload.facebook.com/ig-api-upload/v27.0/${id}` })
    }
    if (path === 'ig1/media') return Response.json({ data: s.media })
    if (path === 'ig1/media_publish') {
      const injected = s.publishFail.shift()
      if (injected) return injected()
      s.publishes++
      const c = s.containers.find(x => x.id === new URLSearchParams(String(init.body)).get('creation_id'))!
      c.status = 'PUBLISHED'
      return Response.json({ id: 'm1' })
    }
    if (path === 'm1') return Response.json({ id: 'm1', permalink: 'https://www.instagram.com/reel/ABC/' })
    const c = s.containers.find(x => x.id === path)
    if (c) {
      if (c.status !== 'PUBLISHED') c.status = s.statuses.shift() ?? 'FINISHED'
      return Response.json({ id: c.id, status_code: c.status })
    }
    return Response.json({ error: { message: `rute tidak dikenal ${path}`, code: 100 } }, { status: 400 })
  }
  return { s, fetchImpl }
}

// Storage with temporary read URLs, like an S3 or R2 bucket.
function bucketLike(): StorageDriver {
  return Object.assign(Object.create(local), { presignGet: async (key: string) => `https://bucket.test/${key}?sig=1` })
}

function setup(over: Partial<InstagramDeps> = {}) {
  const ig = fakeInstagram()
  const deps: InstagramDeps = { fetch: ig.fetchImpl, token: async () => 'ig-token', storage: async () => local, ...over }
  return { ig, adapter: instagramAdapter(deps) }
}

function runner(scheduledAt: number, extra: Record<string, unknown> = {}) {
  let checkpoint: Record<string, unknown> | null = null
  const ctx = (now: number): PublishContext => ({
    target: { id: 't1', workspaceId: 'w', scheduledAt, platform: 'instagram' } as PublishContext['target'],
    content: { id: 'c1', title: 'Judul', text: 'Teks utama', hashtags: '#reels', videoPath: 'ws/video.mp4', videoBytes: SIZE, durationSec: 15, mime: 'video/mp4', platformJson: null, ...extra } as PublishContext['content'],
    channel: { id: 'ig', externalId: 'ig1' } as PublishContext['channel'],
    checkpoint,
    attempt: 1,
    now,
    saveCheckpoint: async (cp) => {
      checkpoint = cp
    },
  })
  return {
    step: async (adapter: ReturnType<typeof instagramAdapter>, now = NOW) => {
      const res = await adapter.step(ctx(now))
      if (res.kind === 'continue') checkpoint = res.checkpoint
      return res
    },
    get checkpoint() {
      return checkpoint
    },
  }
}

describe('adapter Instagram Reels', () => {
  it('upload biner tanpa URL publik, menunggu jam tayang, lalu publish tepat di jamnya', async () => {
    const { ig, adapter } = setup()
    const at = NOW + 30 * MIN
    const run = runner(at)
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 30 * MIN })
    expect(ig.s.containers[0]!.params).toMatchObject({ media_type: 'REELS', upload_type: 'resumable', caption: 'Teks utama\n\n#reels', share_to_feed: 'true' })
    expect(ig.s.containers[0]!.data.equals(Buffer.from(video))).toBe(true)
    expect(ig.s.publishes).toBe(0)
    expect(await run.step(adapter, at)).toEqual({ kind: 'published', postId: 'm1', postUrl: 'https://www.instagram.com/reel/ABC/' })
    expect(ig.s.publishes).toBe(1)
  })

  it('status dicek per menit sampai FINISHED', async () => {
    const { ig, adapter } = setup()
    ig.s.statuses = ['IN_PROGRESS', 'IN_PROGRESS']
    const run = runner(NOW)
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: MIN })
    expect(await run.step(adapter, NOW + MIN)).toMatchObject({ kind: 'continue', delayMs: MIN })
    expect(await run.step(adapter, NOW + 2 * MIN)).toMatchObject({ kind: 'published', postId: 'm1' })
  })

  it('upload putus: container baru dibuat, video dikirim ulang dari awal', async () => {
    const { ig, adapter } = setup()
    ig.s.failUpload = 1
    const run = runner(NOW)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'instagram_unreachable', permanent: false })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(ig.s.containers.map(c => c.id)).toEqual(['c1', 'c2'])
    expect(ig.s.containers[1]!.data.length).toBe(SIZE)
  })

  it('publish yang jawabannya hilang tidak dikirim ulang, media dicari dari akun', async () => {
    const { ig, adapter } = setup()
    ig.s.publishFail.push(() => {
      ig.s.containers[0]!.status = 'PUBLISHED'
      ig.s.media = [{ id: 'm1', timestamp: new Date(NOW).toISOString() }]
      throw new TypeError('fetch failed')
    })
    const run = runner(NOW)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'instagram_unreachable' })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published', postId: 'm1' })
    expect(ig.s.publishes).toBe(0)
  })

  it('publish ditolak dengan pasti boleh dicoba lagi', async () => {
    const { ig, adapter } = setup()
    ig.s.publishFail.push(() => Response.json({ error: { message: 'Please retry', code: 2, is_transient: true } }, { status: 500 }))
    const run = runner(NOW)
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'instagram_temporary', permanent: false })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(ig.s.publishes).toBe(1)
    expect(ig.s.containers).toHaveLength(1)
  })

  it('cover dari bucket lewat URL sementara, dari disk lokal dilewati dengan peringatan', async () => {
    const bucket = setup({ storage: async () => bucketLike() })
    await runner(NOW, { coverPath: 'ws/cover.jpg' }).step(bucket.adapter)
    expect(bucket.ig.s.containers[0]!.params.cover_url).toBe('https://bucket.test/ws/cover.jpg?sig=1')

    const disk = setup()
    const done = await runner(NOW, { coverPath: 'ws/cover.jpg' }).step(disk.adapter)
    expect(disk.ig.s.containers[0]!.params.cover_url).toBeUndefined()
    expect(done).toMatchObject({ kind: 'published', warning: { code: 'instagram_cover_local' } })
  })

  it('batas publish habis: ditunda satu jam tanpa membuat container', async () => {
    const { ig, adapter } = setup()
    ig.s.usage = 100
    expect(await runner(NOW).step(adapter)).toMatchObject({ kind: 'continue', delayMs: 60 * MIN, notice: { code: 'instagram_limit_deferred' } })
    expect(ig.s.containers).toHaveLength(0)
  })

  it('gagal diproses Instagram jadi error permanen', async () => {
    const { ig, adapter } = setup()
    ig.s.statuses = ['ERROR']
    await expect(runner(NOW).step(adapter)).rejects.toMatchObject({ code: 'instagram_processing_failed', permanent: true })
  })

  it('caption maksimal 2.200 karakter, teks khusus Instagram didahulukan', () => {
    expect(reelCaption({ text: 'x'.repeat(3000), hashtags: null, platformJson: null } as PublishContext['content'])).toHaveLength(2200)
    expect(reelCaption({ text: 'A', hashtags: '#b', platformJson: JSON.stringify({ instagram: { caption: 'Khusus IG' } }) } as PublishContext['content'])).toBe('Khusus IG')
  })
})

describe('adapter Instagram foto dan carousel', () => {
  const item = (key: string, igKey = key) => ({ key, width: 1080, height: 1350, bytes: 1, fit: 'original', ig: { key: igKey, width: 1080, height: 1350, bytes: 1 } })

  it('foto tunggal lewat image_url dari bucket, lalu publish di jam tayang', async () => {
    const { ig, adapter } = setup({ storage: async () => bucketLike() })
    const run = runner(NOW, { kind: 'photo', videoPath: null, mediaJson: JSON.stringify([item('ws/p1.jpg')]) })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published', postId: 'm1' })
    expect(ig.s.containers).toHaveLength(1)
    expect(ig.s.containers[0]!.params).toMatchObject({ image_url: 'https://bucket.test/ws/p1.jpg?sig=1', caption: 'Teks utama\n\n#reels' })
    expect(ig.s.containers[0]!.params.media_type).toBeUndefined()
  })

  it('carousel memakai versi Instagram tiap foto, lalu satu container CAROUSEL', async () => {
    const { ig, adapter } = setup({ storage: async () => bucketLike() })
    const at = NOW + 10 * MIN
    const run = runner(at, { kind: 'carousel', videoPath: null, mediaJson: JSON.stringify([item('ws/p1.jpg'), item('ws/p2.jpg', 'ws/p2-ig.jpg')]) })
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 10 * MIN })
    expect(ig.s.containers.map(c => c.params.image_url ?? c.params.media_type)).toEqual(['https://bucket.test/ws/p1.jpg?sig=1', 'https://bucket.test/ws/p2-ig.jpg?sig=1', 'CAROUSEL'])
    expect(ig.s.containers[0]!.params.is_carousel_item).toBe('true')
    expect(ig.s.containers[2]!.params).toMatchObject({ children: 'c1,c2', caption: 'Teks utama\n\n#reels' })
    expect(await run.step(adapter, at)).toMatchObject({ kind: 'published', postId: 'm1' })
    expect(ig.s.publishes).toBe(1)
  })

  it('disk server tanpa URL publik ditolak permanen dengan pesan yang jelas', async () => {
    const { adapter } = setup()
    const run = runner(NOW, { kind: 'photo', videoPath: null, mediaJson: JSON.stringify([item('ws/p1.jpg')]) })
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'instagram_photo_needs_url', permanent: true })
  })
})

describe('adapter Instagram Story', () => {
  const storyCtx = (content: Record<string, unknown>) => ({
    target: { id: 't1', workspaceId: 'w', scheduledAt: NOW, platform: 'instagram', format: 'story' },
    content: { id: 'c1', text: 'Teks utama', hashtags: '#reels', platformJson: null, ...content },
    channel: { id: 'ig', externalId: 'ig1' },
    checkpoint: null,
    attempt: 1,
    now: NOW,
    saveCheckpoint: async () => {},
  }) as unknown as PublishContext

  it('Story video lewat upload resumable tanpa caption dan cover', async () => {
    const { ig, adapter } = setup({ storage: async () => bucketLike() })
    const res = await adapter.step(storyCtx({ kind: 'video', videoPath: 'ws/video.mp4', videoBytes: SIZE, durationSec: 15, coverPath: 'ws/cover.jpg' }))
    expect(res).toMatchObject({ kind: 'published', postId: 'm1' })
    expect(ig.s.containers[0]!.params).toEqual({ media_type: 'STORIES', upload_type: 'resumable', access_token: 'ig-token' })
    expect(ig.s.containers[0]!.data.equals(Buffer.from(video))).toBe(true)
  })

  it('Story foto memakai foto asli lewat image_url, bukan versi feed', async () => {
    const { ig, adapter } = setup({ storage: async () => bucketLike() })
    const item = { key: 'ws/tall.jpg', width: 1080, height: 1920, bytes: 1, fit: 'crop', ig: { key: 'ws/tall-ig.jpg', width: 1080, height: 1350, bytes: 1 } }
    expect(await adapter.step(storyCtx({ kind: 'photo', videoPath: null, mediaJson: JSON.stringify([item]) }))).toMatchObject({ kind: 'published' })
    expect(ig.s.containers[0]!.params).toEqual({ media_type: 'STORIES', image_url: 'https://bucket.test/ws/tall.jpg?sig=1', access_token: 'ig-token' })
  })
})
