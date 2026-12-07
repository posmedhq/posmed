// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Permanent 180×320 (9:16) thumbnail for the post list, made in the browser from the cover or a video frame.
// JPEG instead of WebP because Safari can't export a canvas as WebP yet. The result is about 10 to 20 KB.
const W = 180
const H = 320

function draw(source: CanvasImageSource, sw: number, sh: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  // Center-crop to 9:16, same as it shows in the feed.
  const scale = Math.max(W / sw, H / sh)
  const dw = sw * scale
  const dh = sh * scale
  ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh)
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('thumb_failed'))), 'image/jpeg', 0.75))
}

export async function thumbFromImage(url: string): Promise<Blob> {
  const img = new Image()
  img.src = url
  await img.decode()
  return draw(img, img.naturalWidth, img.naturalHeight)
}

// A frame around the first second, so videos that open with a fade-in aren't black.
export async function thumbFromVideo(url: string): Promise<Blob> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true })
    video.addEventListener('error', () => reject(new Error('thumb_failed')), { once: true })
  })
  video.currentTime = Math.min(1, (video.duration || 0) / 2)
  await new Promise<void>(resolve => video.addEventListener('seeked', () => resolve(), { once: true }))
  const blob = await draw(video, video.videoWidth, video.videoHeight)
  video.removeAttribute('src')
  video.load()
  return blob
}
