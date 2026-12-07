// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Shrinks a photo in the browser before upload: center-cropped to a square, converted to 256×256 WebP.
// Phone originals can be several MB, the result is usually 10 to 30 KB.
export const IMAGE_INPUT_MAX_BYTES = 15 * 1024 * 1024

export async function resizeImageToDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('image_type')
  if (file.size > IMAGE_INPUT_MAX_BYTES) throw new Error('image_too_large')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('image_unreadable')
  })
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('image_unreadable')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size)
  bitmap.close()
  // Older browsers without WebP support return PNG, which the server still accepts.
  return canvas.toDataURL('image/webp', 0.85)
}

// Video cover: keeps the original aspect ratio, longest side at most 1920 px, saved as JPEG under 2 MB (the YouTube
// thumbnails.set limit). Quality steps down if the result is still too big.
export const COVER_MAX_BYTES = 2 * 1024 * 1024

export async function resizeCover(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('image_type')
  if (file.size > IMAGE_INPUT_MAX_BYTES) throw new Error('image_too_large')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('image_unreadable')
  })
  if (Math.max(bitmap.width, bitmap.height) < 640) {
    bitmap.close()
    throw new Error('image_too_small')
  }
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('image_unreadable')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const quality of [0.92, 0.85, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', quality))
    if (blob && blob.size <= COVER_MAX_BYTES) return blob
  }
  throw new Error('image_too_large')
}
