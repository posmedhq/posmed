// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Photo and carousel posts. Used by the server and the composer.
//
// Each photo is stored as the original JPEG (used by Facebook, any ratio) and, when needed, one Instagram-specific
// JPEG cropped or padded with a plain background in the browser. Instagram's API only accepts JPEGs with a ratio
// of 4:5 to 1.91:1 and at most 8 MB (IG User Media docs, checked 9 Nov 2026).

export const PHOTO_MAX_COUNT = 10
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024
export const PHOTO_MIN_SIDE = 320
// Longest side when the browser converts a photo to JPEG. Instagram scales down to 1440 wide on its own.
export const PHOTO_EXPORT_MAX_SIDE = 2048
export const IG_RATIO_MIN = 4 / 5
export const IG_RATIO_MAX = 1.91

// How the photo is adapted for Instagram. original means it is used as is (its ratio is already within limits).
export type PhotoFit = 'original' | 'crop' | 'pad' | 'skip'

export interface PhotoItem {
  // Original JPEG for Facebook.
  key: string
  width: number
  height: number
  bytes: number
  // JPEG for Instagram. Same as key when the original is already within limits, null when Instagram is skipped.
  ig: { key: string, width: number, height: number, bytes: number } | null
  fit: PhotoFit
}

// Small tolerance for pixel rounding, for example 1080×1351.
export function igRatioOk(width: number, height: number): boolean {
  if (!width || !height) return false
  const r = width / height
  return r >= IG_RATIO_MIN - 0.005 && r <= IG_RATIO_MAX + 0.005
}

// Nearest ratio Instagram accepts, for cropping or the plain background.
export function igTargetRatio(width: number, height: number): number {
  const r = width / height
  return Math.min(IG_RATIO_MAX, Math.max(IG_RATIO_MIN, r))
}

export function parsePhotos(json: string | null | undefined): PhotoItem[] {
  if (!json) return []
  try {
    const list = JSON.parse(json) as unknown
    return Array.isArray(list) ? list as PhotoItem[] : []
  }
  catch {
    return []
  }
}
