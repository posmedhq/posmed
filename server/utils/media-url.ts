// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Temporary read URL for files on server disk, so platforms that download from a URL (Instagram photos) still
// work without a bucket. Only applies when Posmed is publicly reachable over HTTPS. The signature is an
// HMAC from the encryption key covering the file key and expiry, so the URL can't be pointed at another file.

const enc = new TextEncoder()

async function sign(secret: string, key: string, exp: number): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(`media-url:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(`${key}\n${exp}`)))
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// Posmed's public address that platforms can reach: from POSMED_PUBLIC_URL (not the request, because the worker
// sends without one), HTTPS, and not localhost or a local network address.
export function reachableOrigin(event: H3Event | undefined): string | null {
  const configured = readEnv(event, 'POSMED_PUBLIC_URL')
  if (!configured) return null
  let url: URL
  try {
    url = new URL(configured)
  }
  catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(url.hostname) || url.hostname.endsWith('.local')) return null
  return url.origin
}

export async function signedMediaUrl(event: H3Event, key: string, ttlSeconds: number, now = Date.now()): Promise<string | null> {
  const origin = reachableOrigin(event)
  if (!origin) return null
  const exp = Math.floor(now / 1000) + ttlSeconds
  return `${origin}/api/media/${key.split('/').map(encodeURIComponent).join('/')}?exp=${exp}&sig=${await sign(encryptionKey(event), key, exp)}`
}

// Video for TikTok PULL_FROM_URL. TikTok only pulls from a domain verified in its developer portal, so this is
// always served from Posmed's own origin (never a bucket redirect), keyed by content ID so the route can look up
// which storage holds the file.
export async function signedVideoUrl(event: H3Event, contentId: string, ttlSeconds: number, now = Date.now()): Promise<string | null> {
  const origin = reachableOrigin(event)
  if (!origin) return null
  const exp = Math.floor(now / 1000) + ttlSeconds
  return `${origin}/api/media/video/${encodeURIComponent(contentId)}?exp=${exp}&sig=${await sign(encryptionKey(event), `video/${contentId}`, exp)}`
}

export async function verifyMediaSignature(event: H3Event, key: string, exp: number, sig: string, now = Date.now()): Promise<boolean> {
  if (!Number.isFinite(exp) || exp * 1000 < now) return false
  const expected = await sign(encryptionKey(event), key, exp)
  // Constant-time comparison so nothing leaks through timing.
  if (expected.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
