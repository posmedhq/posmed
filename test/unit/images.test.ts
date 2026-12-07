// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IMAGE_MAX_BYTES, imageUrl, parseImageInput } from '../../server/utils/images'

const png = readFileSync(join(import.meta.dirname, '../fixtures/media/logo.png'))
const dataUrl = (bytes: Uint8Array, label = 'image/png') => `data:${label};base64,${Buffer.from(bytes).toString('base64')}`

describe('gambar dari browser', () => {
  it('PNG, JPEG, dan WebP dikenali dari isinya', () => {
    expect(parseImageInput(dataUrl(png))).toMatchObject({ mime: 'image/png', bytes: png.length })
    expect(parseImageInput(dataUrl(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 0]), 'image/jpeg'))?.mime).toBe('image/jpeg')
    const webp = new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')])
    expect(parseImageInput(dataUrl(webp, 'image/webp'))?.mime).toBe('image/webp')
  })

  it('label data URL tidak dipercaya, isi yang bukan gambar ditolak', () => {
    expect(parseImageInput(dataUrl(Buffer.from('<svg onload=alert(1)>'), 'image/png'))).toBeNull()
    expect(parseImageInput('data:text/html;base64,PGgxPg==')).toBeNull()
    expect(parseImageInput('https://contoh.id/logo.png')).toBeNull()
    expect(parseImageInput(42)).toBeNull()
  })

  it('gambar di atas batas ditolak', () => {
    const big = new Uint8Array(IMAGE_MAX_BYTES + 10)
    big.set(png.subarray(0, 8))
    expect(parseImageInput(dataUrl(big))).toBeNull()
  })

  it('URL gambar hanya dibuat kalau ada ID', () => {
    expect(imageUrl('abc')).toBe('/api/images/abc')
    expect(imageUrl(null)).toBeNull()
  })
})
