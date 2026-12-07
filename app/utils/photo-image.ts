// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { IG_RATIO_MAX, IG_RATIO_MIN, PHOTO_EXPORT_MAX_SIDE, igRatioOk } from '#shared/photos'

// Browser-side image processing for photo posts. Every photo becomes JPEG (Instagram only accepts JPEG), and the
// Instagram version is built here with a crop or a plain background, because the server doesn't process images.

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = url
  await img.decode()
  return img
}

function toJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('image_encode'))), 'image/jpeg', quality))
}

// Original photo as JPEG, longest side at most 2048 px. Aspect ratio is unchanged.
export async function photoOriginal(file: File): Promise<{ blob: Blob, width: number, height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const scale = Math.min(1, PHOTO_EXPORT_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.round(img.naturalWidth * scale)
    const height = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
    return { blob: await toJpeg(canvas), width, height }
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

// Target ratio when fitting a photo for Instagram: portrait to 4:5, too wide to 1.91:1, landscape that's still within
// limits to 1:1.
export function fitRatio(width: number, height: number): number {
  const r = width / height
  if (r < 1) return IG_RATIO_MIN
  if (r > IG_RATIO_MAX) return IG_RATIO_MAX
  return 1
}

// Readable ratio name, for example 9:16 or 4:5. Anything that isn't a common ratio gets a decimal.
export function ratioLabel(width: number, height: number): string {
  const r = width / height
  const known: [number, string][] = [[9 / 16, '9:16'], [2 / 3, '2:3'], [3 / 4, '3:4'], [4 / 5, '4:5'], [1, '1:1'], [5 / 4, '5:4'], [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 9, '16:9'], [1.91, '1.91:1'], [2, '2:1']]
  const hit = known.find(([v]) => Math.abs(v - r) < 0.02)
  return hit ? hit[1] : `${r.toFixed(2)}:1`
}

export const ratioOk = igRatioOk

// Instagram version: crop trims the excess (pos from 0 to 1 picks the visible part, 0.5 is center), pad adds a
// colored background on the short sides.
export async function photoForInstagram(url: string, width: number, height: number, fit: 'crop' | 'pad', pos: number, color: string): Promise<Blob> {
  const img = await loadImage(url)
  const target = fitRatio(width, height)
  const r = width / height
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  if (fit === 'crop') {
    // Taller than the target: crop top and bottom. Wider: crop left and right.
    const cw = r > target ? Math.round(height * target) : width
    const ch = r > target ? height : Math.round(width / target)
    canvas.width = cw
    canvas.height = ch
    const sx = (width - cw) * pos
    const sy = (height - ch) * pos
    ctx.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch)
  }
  else {
    const cw = r < target ? Math.round(height * target) : width
    const ch = r < target ? height : Math.round(width / target)
    canvas.width = cw
    canvas.height = ch
    ctx.fillStyle = color
    ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(img, (cw - width) / 2, (ch - height) / 2, width, height)
  }
  return toJpeg(canvas)
}
