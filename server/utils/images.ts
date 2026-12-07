// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { images } from '../db/schema'
import type { Db } from '../db/types'
import { randomToken } from './secrets'

// Limit after shrinking in the browser. A 256×256 WebP is usually 10 to 30 KB, so 300 KB is plenty.
export const IMAGE_MAX_BYTES = 300 * 1024

const SIGNATURES: [string, (b: Uint8Array) => boolean][] = [
  ['image/webp', b => b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP'],
  ['image/png', b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47],
  ['image/jpeg', b => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF],
]

// Accepts an image data URL from the browser. The file type comes from the content, not the data URL label.
export function parseImageInput(value: unknown): { mime: string, base64: string, bytes: number } | null {
  if (typeof value !== 'string') return null
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match) return null
  const base64 = match[1]!
  if (base64.length > Math.ceil(IMAGE_MAX_BYTES / 3) * 4) return null
  let raw: Uint8Array
  try {
    raw = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  }
  catch {
    return null
  }
  const mime = SIGNATURES.find(([, test]) => test(raw))?.[0]
  if (!mime || raw.length > IMAGE_MAX_BYTES) return null
  return { mime, base64, bytes: raw.length }
}

export function imageUrl(id: string | null | undefined): string | null {
  return id ? `/api/images/${id}` : null
}

export function newImageId(): string {
  return randomToken(24)
}

// Insert statement for a new image, batched together with the update that points at it.
export function imageValues(id: string, image: { mime: string, base64: string, bytes: number }, userId: string, now = Date.now()) {
  return { id, mime: image.mime, data: image.base64, bytes: image.bytes, createdBy: userId, createdAt: now }
}

export function deleteImageQuery(db: Db, id: string) {
  return db.delete(images).where(eq(images.id, id))
}
