// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStorage } from '../../server/storage'
import type { StorageDriver } from '../../server/storage/types'
import { videoResource, youtubeAdapter, type FetchLike, type YouTubeDeps } from '../../server/publishing/youtube'
import type { PublishContext } from '../../server/publishing/types'

const root = mkdtempSync(join(tmpdir(), 'posmed-yt-'))
let storage: StorageDriver
const SIZE = 700 * 1024
const video = new Uint8Array(SIZE).map((_, i) => i % 251)
const NOW = Date.UTC(2026, 10, 10, 0, 0)
const MIN = 60_000

beforeAll(async () => {
  storage = getStorage({ driver: 'local', root })
  await storage.put('ws/video.mp4', video)
  await storage.put('ws/cover.jpg', new Uint8Array([0xFF, 0xD8, 1, 2, 3]))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

// Fake YouTube that runs the resumable upload protocol in memory.
function fakeYouTube() {
  const sessions = new Map<string, { size: number, data: Buffer, meta: Record<string, unknown> }>()
  // failInit for the session creation response, failPut for chunk responses.
  const state = { inits: 0, statusQueries: 0, puts: 0, failInit: [] as (() => Response)[], failPut: [] as (() => Response)[], meta: null as Record<string, unknown> | null }
  // Cover: video processing statuses in order starting from processing, then the thumbnails.set response.
  const thumb = { processing: [] as string[], set: [] as number[], setCalls: 0, listCalls: 0 }
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = new Headers(init.headers)
    if (url.includes('/youtube/v3/videos?part=processingDetails')) {
      thumb.listCalls++
      return Response.json({ items: [{ processingDetails: { processingStatus: thumb.processing.shift() ?? 'succeeded' } }] })
    }
    if (url.includes('/thumbnails/set')) {
      thumb.setCalls++
      const status = thumb.set.shift() ?? 200
      return status === 200 ? Response.json({ items: [{ default: {} }] }) : Response.json({ error: { message: 'thumb', errors: [{ reason: status === 403 ? 'forbidden' : 'backendError' }] } }, { status })
    }
    if (url.includes('uploadType=resumable')) {
      const injected = state.failInit.shift()
      if (injected) return injected()
      state.inits++
      const id = `s${state.inits}`
      state.meta = JSON.parse(String(init.body))
      sessions.set(id, { size: Number(headers.get('x-upload-content-length')), data: Buffer.alloc(0), meta: state.meta! })
      return new Response(null, { status: 200, headers: { location: `https://upload.youtube.test/${id}` } })
    }
    const session = sessions.get(url.split('/').pop()!)
    if (!session) return new Response(null, { status: 404 })
    const range = headers.get('content-range')!
    if (range.startsWith('bytes */')) {
      state.statusQueries++
      return session.data.length
        ? new Response(null, { status: 308, headers: { range: `bytes=0-${session.data.length - 1}` } })
        : new Response(null, { status: 308 })
    }
    state.puts++
    const body = new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer())
    const injected = state.failPut.shift()
    if (injected) return injected()
    const start = Number(/bytes (\d+)-/.exec(range)![1])
    expect(start).toBe(session.data.length)
    expect(body.length).toBe(Number(headers.get('content-length')))
    session.data = Buffer.concat([session.data, body])
    if (session.data.length === session.size) return Response.json({ id: 'vid123' }, { status: 200 })
    return new Response(null, { status: 308, headers: { range: `bytes=0-${session.data.length - 1}` } })
  }
  return { state, sessions, thumb, fetchImpl }
}

function setup(over: Partial<YouTubeDeps> = {}) {
  const yt = fakeYouTube()
  const quota = { reserved: 0, exhausted: 0, units: 0, allow: true }
  const deps: YouTubeDeps = {
    fetch: yt.fetchImpl,
    accessToken: async () => 'token-uji',
    storage: async () => storage,
    quota: {
      project: async () => 'client-uji',
      reserve: async () => {
        quota.reserved++
        return quota.allow
      },
      exhausted: async () => {
        quota.exhausted++
      },
      addUnits: async (_p, units) => {
        quota.units += units
      },
      resetAt: now => now + 10 * 60 * MIN,
    },
    chunkSize: 256 * 1024,
    chunksPerStep: 2,
    ...over,
  }
  return { yt, quota, adapter: youtubeAdapter(deps) }
}

// Runs steps like the engine: a checkpoint saved mid-step carries over to the next step.
function runner(scheduledAt = NOW + 30 * MIN, extra: Record<string, unknown> = {}) {
  let checkpoint: Record<string, unknown> | null = null
  const ctx = (now: number): PublishContext => ({
    target: { id: 't1', workspaceId: 'w', scheduledAt, platform: 'youtube' } as PublishContext['target'],
    content: { id: 'c1', title: 'Kenapa <es> batu bening?', text: 'Penjelasan singkat', hashtags: '#sains', videoPath: 'ws/video.mp4', videoBytes: SIZE, mime: 'video/mp4', platformJson: null, ...extra } as PublishContext['content'],
    channel: { id: 'yt' } as PublishContext['channel'],
    checkpoint,
    attempt: 1,
    now,
    saveCheckpoint: async (cp) => {
      checkpoint = cp
    },
  })
  return {
    step: async (adapter: ReturnType<typeof youtubeAdapter>, now = NOW) => {
      const res = await adapter.step(ctx(now))
      if (res.kind === 'continue') checkpoint = res.checkpoint
      return res
    },
    get checkpoint() {
      return checkpoint
    },
  }
}

describe('adapter YouTube', () => {
  it('upload per potongan lintas langkah, private dengan publishAt di jam jadwal', async () => {
    const { yt, adapter } = setup()
    const run = runner()
    // 700 KiB in 256 KiB chunks, two chunks per step: the first step stops at 512 KiB.
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', checkpoint: { offset: 512 * 1024 } })
    const done = await run.step(adapter)
    expect(done).toEqual({ kind: 'published', postId: 'vid123', postUrl: 'https://www.youtube.com/shorts/vid123', publishedAt: NOW + 30 * MIN })
    expect(yt.state.inits).toBe(1)
    expect(yt.state.statusQueries).toBe(1)
    expect(yt.sessions.get('s1')!.data.equals(Buffer.from(video))).toBe(true)
    expect(yt.state.meta).toEqual({
      snippet: { title: 'Kenapa es batu bening?', description: 'Penjelasan singkat\n\n#sains', categoryId: '22' },
      status: { privacyStatus: 'private', publishAt: new Date(NOW + 30 * MIN).toISOString(), selfDeclaredMadeForKids: false },
    })
  })

  it('jadwal kurang dari 5 menit lagi langsung public tanpa publishAt', async () => {
    const { yt, adapter } = setup({ chunksPerStep: 5 })
    const run = runner(NOW + 2 * MIN)
    const done = await run.step(adapter)
    expect(done).toMatchObject({ kind: 'published', postId: 'vid123' })
    expect(done).not.toHaveProperty('publishedAt')
    expect(yt.state.meta!.status).toEqual({ privacyStatus: 'public', selfDeclaredMadeForKids: false })
  })

  it('potongan yang gagal dilanjutkan dari byte terakhir yang diterima, tanpa sesi baru', async () => {
    const { yt, adapter } = setup()
    const run = runner()
    // The first chunk is accepted, the second fails with 503.
    yt.state.failPut.push(() => new Response(null, { status: 308, headers: { range: 'bytes=0-262143' } }), () => Response.json({ error: { message: 'Backend Error', errors: [{ reason: 'backendError' }] } }, { status: 503 }))
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'youtube_temporary', permanent: false })
    // The session is saved even when the step fails.
    expect(run.checkpoint).toMatchObject({ session: 'https://upload.youtube.test/s1' })
    const done = await (async () => {
      let res = await run.step(adapter)
      while (res.kind === 'continue') res = await run.step(adapter)
      return res
    })()
    expect(done).toMatchObject({ kind: 'published', postId: 'vid123' })
    expect(yt.state.inits).toBe(1)
  })

  it('sesi kedaluwarsa memulai upload baru dari awal', async () => {
    const { yt, adapter } = setup({ chunksPerStep: 1 })
    const run = runner()
    await run.step(adapter)
    yt.sessions.clear()
    let res = await run.step(adapter)
    while (res.kind === 'continue') res = await run.step(adapter)
    expect(res).toMatchObject({ kind: 'published' })
    expect(yt.state.inits).toBe(2)
  })

  it('jatah Posmed habis: upload ditunda sampai reset tanpa menghubungi YouTube', async () => {
    const { yt, quota, adapter } = setup()
    quota.allow = false
    const res = await runner().step(adapter)
    expect(res).toMatchObject({ kind: 'continue', notice: { code: 'youtube_quota_deferred', data: { by: 'posmed' } } })
    expect((res as { delayMs: number }).delayMs).toBe(10 * 60 * MIN + 2 * MIN)
    expect(yt.state.inits).toBe(0)
  })

  it('YouTube menjawab kuota habis: project ditandai habis lalu ditunda', async () => {
    const { yt, quota, adapter } = setup()
    yt.state.failInit.push(() => Response.json({ error: { message: 'quota', errors: [{ reason: 'uploadLimitExceeded' }] } }, { status: 403 }))
    expect(await runner().step(adapter)).toMatchObject({ kind: 'continue', notice: { data: { by: 'youtube' } } })
    expect(quota.exhausted).toBe(1)
  })

  it('error permanen dan sementara dibedakan', async () => {
    const cases: [number, string, string, boolean][] = [
      [400, 'invalidTitle', 'youtube_invalid', true],
      [403, 'forbidden', 'youtube_forbidden', true],
      [403, 'youtubeSignupRequired', 'youtube_no_channel', true],
      [401, 'authError', 'youtube_unauthorized', false],
      [500, 'backendError', 'youtube_temporary', false],
    ]
    for (const [status, reason, code, permanent] of cases) {
      const { yt, adapter } = setup()
      yt.state.failInit.push(() => Response.json({ error: { message: `<b>${reason}</b>`, errors: [{ reason }] } }, { status }))
      await expect(runner().step(adapter)).rejects.toMatchObject({ code, permanent })
    }
  })

  it('judul dan deskripsi khusus YouTube dipakai, judul dipotong 100 karakter', () => {
    const res = videoResource({ title: 'Umum', text: 'Teks umum', hashtags: null, caption: null, platformJson: JSON.stringify({ youtube: { title: 'x'.repeat(120), caption: 'Khusus YT' } }) } as PublishContext['content'], null)
    expect(res.snippet.title).toHaveLength(100)
    expect(res.snippet.description).toBe('Khusus YT')
  })

  it('visibilitas: publik dijadwalkan lewat publishAt, tidak publik dan pribadi tanpa jadwal', () => {
    const at = NOW + 2 * 60 * MIN
    const content = (privacy?: string) => ({ title: 'Judul', text: 'Teks', hashtags: null, caption: null, platformJson: privacy ? JSON.stringify({ youtube: { privacy } }) : null }) as PublishContext['content']
    expect(videoResource(content(), at).status).toMatchObject({ privacyStatus: 'private', publishAt: new Date(at).toISOString() })
    expect(videoResource(content(), null).status.privacyStatus).toBe('public')
    expect(videoResource(content('unlisted'), null).status).toEqual({ privacyStatus: 'unlisted', selfDeclaredMadeForKids: false })
    expect(videoResource(content('private'), null).status.privacyStatus).toBe('private')
    expect(videoResource(content('aneh'), null).status.privacyStatus).toBe('public')
  })
})

describe('cover YouTube', () => {
  const finish = async (adapter: ReturnType<typeof youtubeAdapter>, run: ReturnType<typeof runner>) => {
    let res = await run.step(adapter)
    let steps = 1
    while (res.kind === 'continue') {
      res = await run.step(adapter)
      steps++
    }
    return { res, steps }
  }

  it('menunggu video selesai diproses lalu memasang cover', async () => {
    const { yt, quota, adapter } = setup({ chunksPerStep: 5 })
    yt.thumb.processing.push('processing', 'processing')
    const { res, steps } = await finish(adapter, runner(NOW + 30 * MIN, { coverPath: 'ws/cover.jpg' }))
    expect(res).toMatchObject({ kind: 'published', postId: 'vid123' })
    expect(res).not.toHaveProperty('warning')
    expect(steps).toBe(3)
    expect(yt.thumb).toMatchObject({ listCalls: 3, setCalls: 1 })
    expect(quota.units).toBe(3 + 50)
  })

  it('channel belum verifikasi HP: cover ditolak, video tetap terbit dengan peringatan', async () => {
    const { yt, adapter } = setup({ chunksPerStep: 5 })
    yt.thumb.set.push(403)
    const { res } = await finish(adapter, runner(NOW + 30 * MIN, { coverPath: 'ws/cover.jpg' }))
    expect(res).toMatchObject({ kind: 'published', postId: 'vid123', warning: { code: 'youtube_thumbnail_forbidden' } })
  })

  it('YouTube error berulang saat memasang cover: berhenti setelah tiga kali, video tetap terbit', async () => {
    const { yt, adapter } = setup({ chunksPerStep: 5 })
    yt.thumb.set.push(503, 503, 503)
    const { res } = await finish(adapter, runner(NOW + 30 * MIN, { coverPath: 'ws/cover.jpg' }))
    expect(res).toMatchObject({ kind: 'published', warning: { code: 'youtube_thumbnail_failed' } })
    expect(yt.thumb.setCalls).toBe(3)
  })

  it('tanpa cover tidak memanggil API cover sama sekali', async () => {
    const { yt, adapter } = setup({ chunksPerStep: 5 })
    await finish(adapter, runner())
    expect(yt.thumb).toMatchObject({ listCalls: 0, setCalls: 0 })
  })
})

describe('upload stream di Node', () => {
  let server: Server
  let base = ''
  const received: { headers: Record<string, string | string[] | undefined>, bytes: number }[] = []
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/init') {
        res.writeHead(200, { location: `${base}/session` }).end()
        return
      }
      let bytes = 0
      req.on('data', (c: Buffer) => bytes += c.length)
      req.on('end', () => {
        received.push({ headers: req.headers, bytes })
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'node-vid' }))
      })
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  afterAll(() => new Promise<void>(r => server.close(() => r())))

  it('potongan dikirim sebagai stream dengan Content-Length lewat fetch Node', async () => {
    const { adapter } = setup({
      fetch: (url, init) => fetch(url.includes('uploadType=resumable') ? `${base}/init` : url, init as RequestInit),
      chunkSize: SIZE + 1024,
    })
    const res = await runner().step(adapter)
    expect(res).toMatchObject({ kind: 'published', postId: 'node-vid' })
    expect(received[0]).toMatchObject({ bytes: SIZE, headers: { 'content-length': String(SIZE), 'content-range': `bytes 0-${SIZE - 1}/${SIZE}` } })
    expect(received[0]!.headers['transfer-encoding']).toBeUndefined()
  })
})
