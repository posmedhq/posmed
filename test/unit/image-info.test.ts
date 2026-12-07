// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { imageInfo } from '../../server/media/image'

// Minimal headers, just enough to read the dimensions.
function png(width: number, height: number) {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, width)
  new DataView(b.buffer).setUint32(20, height)
  return b
}
function jpeg(width: number, height: number) {
  // SOI, a short APP0 segment, then SOF0 holding precision, height, and width.
  return new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00, 0xFF, 0xC0, 0x00, 0x11, 0x08, height >> 8, height & 0xFF, width >> 8, width & 0xFF, 0x03, 0, 0, 0, 0])
}

describe('imageInfo', () => {
  it('membaca jenis dan ukuran PNG dan JPEG', () => {
    expect(imageInfo(png(1080, 1920))).toEqual({ type: 'image/png', width: 1080, height: 1920 })
    expect(imageInfo(jpeg(1280, 720))).toEqual({ type: 'image/jpeg', width: 1280, height: 720 })
  })

  it('menolak file yang bukan gambar atau rusak', () => {
    expect(imageInfo(new TextEncoder().encode('bukan gambar sama sekali'))).toBeNull()
    expect(imageInfo(new Uint8Array([0xFF, 0xD8, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]))).toBeNull()
  })
})
