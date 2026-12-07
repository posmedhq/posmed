// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStorage } from '../../server/storage'
import type { StorageDriver } from '../../server/storage/types'
import { chunkPlan, tiktokAdapter, tiktokCaption, type TiktokDeps } from '../../server/publishing/tiktok'
import type { FetchLike, TiktokMode } from '../../server/platforms/tiktok'
import type { PublishContext } from '../../server/publishing/types'

const MB = 1024 * 1024
const root = mkdtempSync(join(tmpdir(), 'posmed-tt-'))
let local: StorageDriver
const SMALL = 200 * 1024
const BIG = 25 * MB
const small = new Uint8Array(SMALL).map((_, i) => i % 241)
const big = new Uint8Array(BIG).map((_, i) => i % 251)
const NOW = Date.UTC(2026, 10, 10, 0, 0)

beforeAll(async () => {
  local = getStorage({ driver: 'local', root })
  await local.put('ws/small.mp4', small)
  await local.put('ws/big.mp4', big)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

// Fake TikTok: creator_info, init, chunked upload, status.
function fakeTiktok() {
  const s = {
    privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    commentDisabled: false,
    inits: [] as { path: string, body: { post_info?: Record<string, unknown>, source_info: { video_size: number, chunk_size: number, total_chunk_count: number } } }[],
    received: [] as Buffer[],
    ranges: [] as string[],
    // Statuses reported in order after the upload completes.
    statuses: [] as string[],
    finalStatus: 'PUBLISH_COMPLETE',
    failReason: undefined as string | undefined,
    publicIds: ['7300000000000000001'] as string[],
    initError: null as null | { status: number, code: string },
    // PULL_FROM_URL init is rejected with url_ownership_unverified.
    pullUnverified: false,
    // The nth upload (1-based) throws a network error after TikTok has received it, or gets a 403.
    dropAfterReceive: 0,
    expireAt: 0,
    puts: 0,
  }
  const uploaded = () => s.received.reduce((n, b) => n + b.length, 0)
  const fetchImpl: FetchLike = async (url, init) => {
    const u = new URL(url)
    if (u.hostname === 'upload.test') {
      s.puts++
      if (s.expireAt === s.puts) return new Response('expired', { status: 403 })
      const h = new Headers(init.headers)
      const data = Buffer.from(init.body as Uint8Array)
      expect(Number(h.get('content-length'))).toBe(data.length)
      s.ranges.push(h.get('content-range')!)
      s.received.push(data)
      if (s.dropAfterReceive === s.puts) throw new TypeError('fetch failed')
      const total = s.inits.at(-1)!.body.source_info.video_size
      return new Response(null, { status: uploaded() >= total ? 201 : 206 })
    }
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tt-token')
    const body = init.body ? JSON.parse(String(init.body)) : {}
    if (u.pathname === '/v2/post/publish/creator_info/query/') {
      return Response.json({ data: { creator_username: 'kreator', creator_nickname: 'Kreator', privacy_level_options: s.privacyOptions, comment_disabled: s.commentDisabled, duet_disabled: false, stitch_disabled: true, max_video_post_duration_sec: 600 }, error: { code: 'ok' } })
    }
    if (u.pathname.endsWith('/init/')) {
      if (s.initError) return Response.json({ error: { code: s.initError.code, message: 'ditolak' } }, { status: s.initError.status })
      if (body.source_info.source === 'PULL_FROM_URL') {
        if (s.pullUnverified) return Response.json({ error: { code: 'url_ownership_unverified', message: 'unverified' } }, { status: 403 })
        s.inits.push({ path: u.pathname, body })
        // TikTok downloads the whole file itself.
        s.received = [Buffer.alloc(body.source_info.video_size ?? 0)]
        return Response.json({ data: { publish_id: `p${s.inits.length}` }, error: { code: 'ok' } })
      }
      s.inits.push({ path: u.pathname, body })
      s.received = []
      return Response.json({ data: { publish_id: `p${s.inits.length}`, upload_url: `https://upload.test/${s.inits.length}` }, error: { code: 'ok' } })
    }
    if (u.pathname === '/v2/post/publish/status/fetch/') {
      const total = s.inits.at(-1)!.body.source_info.video_size ?? 0
      const done = uploaded() >= total
      const status = !done ? 'PROCESSING_UPLOAD' : (s.statuses.shift() ?? s.finalStatus)
      // IDs come as raw numbers like TikTok's response, not strings.
      const ids = status === 'PUBLISH_COMPLETE' ? s.publicIds.join(',') : ''
      return new Response(`{"data":{"status":"${status}","uploaded_bytes":${uploaded()},${status === 'FAILED' ? `"fail_reason":"${s.failReason}",` : ''}"publicaly_available_post_id":[${ids}]},"error":{"code":"ok"}}`, { headers: { 'content-type': 'application/json' } })
    }
    return Response.json({ error: { code: 'not_found', message: u.pathname } }, { status: 404 })
  }
  return { s, fetchImpl }
}

function setup(mode: TiktokMode = 'direct', over: Partial<TiktokDeps> = {}) {
  const tt = fakeTiktok()
  const deps: TiktokDeps = { fetch: tt.fetchImpl, token: async () => 'tt-token', storage: async () => local, mode: async () => mode, ...over }
  return { tt, adapter: tiktokAdapter(deps) }
}

const SETTINGS = { privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true }

function runner(extra: Record<string, unknown> = {}, settings: Record<string, unknown> | null = SETTINGS) {
  let checkpoint: Record<string, unknown> | null = null
  const ctx = (now: number): PublishContext => ({
    target: { id: 't1', workspaceId: 'w', scheduledAt: NOW, platform: 'tiktok' } as PublishContext['target'],
    content: { id: 'c1', title: 'Judul', text: 'Teks utama', hashtags: '#fyp', videoPath: 'ws/small.mp4', videoBytes: SMALL, durationSec: 15, mime: 'video/mp4', platformJson: settings ? JSON.stringify({ tiktok: settings }) : null, ...extra } as PublishContext['content'],
    channel: { id: 'tt', externalId: 'open1' } as PublishContext['channel'],
    checkpoint,
    attempt: 1,
    now,
    saveCheckpoint: async (cp) => {
      checkpoint = cp
    },
  })
  return {
    step: async (adapter: ReturnType<typeof tiktokAdapter>, now = NOW) => {
      const res = await adapter.step(ctx(now))
      if (res.kind === 'continue') checkpoint = res.checkpoint
      return res
    },
  }
}

describe('adapter TikTok', () => {
  it('Direct Post: creator_info dicek, pilihan pengguna dikirim, video satu chunk, lalu tayang', async () => {
    const { tt, adapter } = setup()
    const res = await runner().step(adapter)
    expect(res).toEqual({ kind: 'published', postId: '7300000000000000001', postUrl: 'https://www.tiktok.com/@kreator/video/7300000000000000001' })
    expect(tt.s.inits[0]!.path).toBe('/v2/post/publish/video/init/')
    expect(tt.s.inits[0]!.body.post_info).toEqual({
      title: 'Teks utama\n\n#fyp',
      privacy_level: 'PUBLIC_TO_EVERYONE',
      disable_comment: false,
      disable_duet: false,
      // Stitch is off on the account, so it stays off even if the user allows it.
      disable_stitch: true,
      brand_content_toggle: false,
      brand_organic_toggle: false,
    })
    expect(tt.s.inits[0]!.body.source_info).toMatchObject({ video_size: SMALL, chunk_size: SMALL, total_chunk_count: 1 })
    expect(Buffer.concat(tt.s.received).equals(Buffer.from(small))).toBe(true)
  })

  it('PULL_FROM_URL: TikTok mengambil video dari URL Posmed, tanpa upload chunk', async () => {
    const { tt, adapter } = setup('direct', { pullUrl: async () => 'https://app.test/api/media/video/c1?exp=1&sig=x' })
    expect(await runner().step(adapter)).toMatchObject({ kind: 'published', postId: '7300000000000000001' })
    expect(tt.s.inits[0]!.body.source_info).toEqual({ source: 'PULL_FROM_URL', video_url: 'https://app.test/api/media/video/c1?exp=1&sig=x' })
    expect(tt.s.puts).toBe(0)
  })

  it('domain belum diverifikasi di TikTok: pindah ke FILE_UPLOAD', async () => {
    const { tt, adapter } = setup('direct', { pullUrl: async () => 'https://app.test/v' })
    tt.s.pullUnverified = true
    expect(await runner().step(adapter)).toMatchObject({ kind: 'published' })
    expect(tt.s.inits).toHaveLength(1)
    expect(tt.s.inits[0]!.body.source_info).toMatchObject({ source: 'FILE_UPLOAD', video_size: SMALL })
    expect(tt.s.puts).toBe(1)
  })

  it('tanpa pilihan privasi tidak dikirim sama sekali', async () => {
    const { tt, adapter } = setup()
    await expect(runner({}, { allowComment: true }).step(adapter)).rejects.toMatchObject({ code: 'tiktok_privacy_required', permanent: true })
    expect(tt.s.inits).toHaveLength(0)
  })

  it('privasi yang tidak tersedia di akun ditolak sebelum init', async () => {
    const { tt, adapter } = setup()
    tt.s.privacyOptions = ['SELF_ONLY']
    await expect(runner().step(adapter)).rejects.toMatchObject({ code: 'tiktok_privacy_unavailable', permanent: true })
    expect(tt.s.inits).toHaveLength(0)
  })

  it('video besar dipecah per chunk berurutan, chunk terakhir menampung sisa', async () => {
    const { tt, adapter } = setup()
    const run = runner({ videoPath: 'ws/big.mp4', videoBytes: BIG })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(tt.s.inits[0]!.body.source_info).toMatchObject({ video_size: BIG, chunk_size: 10 * MB, total_chunk_count: 2 })
    expect(tt.s.ranges).toEqual([`bytes 0-${10 * MB - 1}/${BIG}`, `bytes ${10 * MB}-${BIG - 1}/${BIG}`])
    expect(Buffer.concat(tt.s.received).equals(Buffer.from(big))).toBe(true)
  })

  it('upload putus dilanjutkan dari chunk yang belum diterima, tanpa init ulang', async () => {
    const { tt, adapter } = setup()
    tt.s.dropAfterReceive = 1
    const run = runner({ videoPath: 'ws/big.mp4', videoBytes: BIG })
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'tiktok_unreachable', permanent: false })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(tt.s.inits).toHaveLength(1)
    expect(Buffer.concat(tt.s.received).equals(Buffer.from(big))).toBe(true)
  })

  it('jawaban chunk terakhir hilang: tidak init ulang, langsung cek status', async () => {
    const { tt, adapter } = setup()
    tt.s.dropAfterReceive = 1
    const run = runner()
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'tiktok_unreachable' })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(tt.s.inits).toHaveLength(1)
    expect(tt.s.puts).toBe(1)
  })

  it('alamat upload kedaluwarsa sebelum lengkap: dimulai dari awal', async () => {
    const { tt, adapter } = setup()
    tt.s.expireAt = 1
    const run = runner()
    await expect(run.step(adapter)).rejects.toMatchObject({ code: 'tiktok_upload_expired', permanent: false })
    expect(await run.step(adapter)).toMatchObject({ kind: 'published' })
    expect(tt.s.inits).toHaveLength(2)
  })

  it('status diproses dicek tiap 30 detik, video private tayang tanpa tautan', async () => {
    const { tt, adapter } = setup()
    tt.s.statuses = ['PROCESSING_UPLOAD']
    tt.s.publicIds = []
    const run = runner()
    expect(await run.step(adapter)).toMatchObject({ kind: 'continue', delayMs: 30_000 })
    expect(await run.step(adapter, NOW + 30_000)).toEqual({ kind: 'published', postId: 'p1', postUrl: null })
  })

  it('cover tidak bisa dipasang: tayang dengan peringatan frame pertama', async () => {
    const { adapter } = setup()
    expect(await runner({ coverPath: 'ws/cover.jpg' }).step(adapter)).toMatchObject({ kind: 'published', warning: { code: 'tiktok_cover_first_frame' } })
  })

  it('inbox: tanpa creator_info, berhenti di awaiting_manual', async () => {
    const { tt, adapter } = setup('inbox')
    tt.s.finalStatus = 'SEND_TO_USER_INBOX'
    expect(await runner({}, null).step(adapter)).toEqual({ kind: 'awaiting_manual', caption: expect.any(String) })
    expect(tt.s.inits[0]!.path).toBe('/v2/post/publish/inbox/video/init/')
    expect(tt.s.inits[0]!.body.post_info).toBeUndefined()
  })

  it('inbox penuh: ditunda sampai slot berikutnya', async () => {
    const { tt, adapter } = setup('inbox', { inboxNextSlot: async () => NOW + 3 * 60 * 60_000 })
    expect(await runner({}, null).step(adapter)).toMatchObject({ kind: 'continue', delayMs: 3 * 60 * 60_000, notice: { code: 'tiktok_limit_deferred' } })
    expect(tt.s.inits).toHaveLength(0)
  })

  it('batas posting harian: ditunda satu jam, lewat sehari dari jadwal dianggap gagal', async () => {
    const { tt, adapter } = setup()
    tt.s.initError = { status: 403, code: 'spam_risk_too_many_posts' }
    expect(await runner().step(adapter)).toMatchObject({ kind: 'continue', delayMs: 60 * 60_000, notice: { code: 'tiktok_limit_deferred' } })
    await expect(runner().step(adapter, NOW + 25 * 60 * 60_000)).rejects.toMatchObject({ permanent: true })
  })

  it('token ditolak berarti akun perlu dihubungkan ulang, app belum diaudit diberi pesan jelas', async () => {
    const a = setup()
    a.tt.s.initError = { status: 401, code: 'access_token_invalid' }
    await expect(runner().step(a.adapter)).rejects.toMatchObject({ code: 'channel_reauth_required', permanent: true })
    const b = setup()
    b.tt.s.initError = { status: 403, code: 'unaudited_client_can_only_post_to_private_accounts' }
    await expect(runner().step(b.adapter)).rejects.toMatchObject({ code: 'tiktok_unaudited', permanent: true })
  })

  it('gagal diproses TikTok: internal dicoba lagi, video ditolak permanen', async () => {
    const a = setup()
    a.tt.s.finalStatus = 'FAILED'
    a.tt.s.failReason = 'internal'
    await expect(runner().step(a.adapter)).rejects.toMatchObject({ code: 'tiktok_temporary', permanent: false })
    const b = setup()
    b.tt.s.finalStatus = 'FAILED'
    b.tt.s.failReason = 'duration_check_failed'
    await expect(runner().step(b.adapter)).rejects.toMatchObject({ code: 'tiktok_video_rejected', permanent: true })
  })

  it('rencana chunk mengikuti aturan TikTok', () => {
    expect(chunkPlan(4 * MB)).toEqual({ chunkSize: 4 * MB, chunks: 1 })
    expect(chunkPlan(12 * MB)).toEqual({ chunkSize: 10 * MB, chunks: 1 })
    expect(chunkPlan(25 * MB)).toEqual({ chunkSize: 10 * MB, chunks: 2 })
    // Very large video: the chunk size grows so it never exceeds 1000 chunks.
    expect(chunkPlan(20_000 * MB).chunks).toBeLessThanOrEqual(1000)
  })

  it('caption khusus TikTok didahulukan, maksimal 2.200 karakter', () => {
    expect(tiktokCaption({ text: 'x'.repeat(3000), hashtags: null, platformJson: null } as PublishContext['content'])).toHaveLength(2200)
    expect(tiktokCaption({ text: 'A', hashtags: null, platformJson: JSON.stringify({ tiktok: { caption: 'Khusus TT' } }) } as PublishContext['content'])).toBe('Khusus TT')
  })
})
