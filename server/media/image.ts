// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Reads the type and size of a cover image from the file header, no extra library. JPEG and PNG only, the
// formats YouTube thumbnails.set and the other platforms' covers accept.

export interface ImageInfo {
  type: 'image/jpeg' | 'image/png'
  width: number
  height: number
}

export const COVER_MAX_BYTES = 2 * 1024 * 1024
// Minimum longest side, matching YouTube's minimum thumbnail width.
export const COVER_MIN_SIDE = 640
// Permanent 180×320 thumbnail for post lists, made in the browser. The longest side is capped to keep it small.
export const THUMB_MAX_BYTES = 100 * 1024
export const THUMB_MAX_SIDE = 480

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // PNG: 8-byte signature, then the IHDR chunk with width and height.
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) }
  }
  // JPEG: find the SOF segment (C0 to CF except C4, C8, CC), which stores height then width.
  if (bytes.length >= 4 && bytes[0] === 0xFF && bytes[1] === 0xD8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xFF) return null
      const marker = bytes[i + 1]!
      if (marker === 0xFF) {
        i++
        continue
      }
      const length = view.getUint16(i + 2)
      if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
        return { type: 'image/jpeg', width: view.getUint16(i + 7), height: view.getUint16(i + 5) }
      }
      i += 2 + length
    }
  }
  return null
}
