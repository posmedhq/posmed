// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPlatforms, type ByteReader, Mp4Error, probeMp4 } from '../../server/media/mp4'

const dir = join(import.meta.dirname, '../fixtures/media')

// Reader over a fixture file that counts the bytes read, to prove mdat is never read.
function reader(name: string): ByteReader & { bytes: number } {
  const data = new Uint8Array(readFileSync(join(dir, name)))
  const r = {
    size: data.length,
    bytes: 0,
    async readAt(offset: number, length: number) {
      const part = data.subarray(offset, Math.min(offset + length, data.length))
      r.bytes += part.length
      return part
    },
  }
  return r
}

describe('parser MP4', () => {
  it('video tegak 9:16 dengan audio AAC', async () => {
    const info = await probeMp4(reader('tegak-2s.mp4'))
    expect(info).toMatchObject({ fastStart: true, fragmented: false, durationSec: 2, video: { codec: 'h264', width: 180, height: 320, rotation: 0, fps: 30 }, audio: { codec: 'aac' } })
  })

  it('moov di akhir file tetap terbaca tanpa membaca mdat', async () => {
    const r = reader('moov-akhir.mp4')
    const info = await probeMp4(r)
    expect(info.fastStart).toBe(false)
    expect(info.durationSec).toBe(2)
    expect(r.bytes).toBeLessThan(r.size / 2)
  })

  it('rotasi 90 derajat membalik ukuran tampilan', async () => {
    const info = await probeMp4(reader('diputar-90.mp4'))
    expect(info.video).toMatchObject({ width: 180, height: 320 })
    expect([90, 270]).toContain(info.video!.rotation)
  })

  it('video tanpa audio dan video landscape', async () => {
    const info = await probeMp4(reader('datar-tanpa-audio.mp4'))
    expect(info.audio).toBeNull()
    expect(info.video).toMatchObject({ width: 320, height: 180, fps: 25 })
  })

  it('MP4 fragmented ditandai dan durasinya tidak ditebak', async () => {
    const info = await probeMp4(reader('fragmented.mp4'))
    expect(info.fragmented).toBe(true)
    expect(info.durationSec).toBeNull()
  })

  it('file terpotong dan bukan MP4 ditolak dengan kode', async () => {
    await expect(probeMp4(reader('terpotong.mp4'))).rejects.toBeInstanceOf(Mp4Error)
    await expect(probeMp4(reader('bukan-video.mp4'))).rejects.toMatchObject({ code: 'not_mp4' })
  })
})

describe('batas per platform', () => {
  it('video 2 detik tegak lolos semua platform kecuali minimal 3 detik Facebook', async () => {
    const result = checkPlatforms(await probeMp4(reader('tegak-2s.mp4')))
    expect(result.youtube.ok && result.instagram.ok && result.tiktok.ok && result.threads.ok).toBe(true)
    expect(result.facebook.reasons).toEqual([{ code: 'too_short', min: 3 }])
  })

  it('video 200 detik ditolak YouTube, lolos platform lain, Facebook lewat jalur video Page', async () => {
    const result = checkPlatforms(await probeMp4(reader('tegak-200s.mp4')))
    expect(result.youtube.reasons).toEqual([{ code: 'too_long', max: 180 }])
    expect([result.instagram.ok, result.threads.ok, result.tiktok.ok, result.facebook.ok]).toEqual([true, true, true, true])
    expect(result.facebook.notes).toEqual([{ code: 'facebook_page_video', reelsMax: 90 }])
    expect(result.instagram.notes).toEqual([])
  })

  it('video landscape ditolak semua platform karena bukan 9:16', async () => {
    const result = checkPlatforms(await probeMp4(reader('datar-tanpa-audio.mp4')))
    expect(result.instagram.reasons).toContainEqual({ code: 'ratio', value: '320×180' })
  })
})
