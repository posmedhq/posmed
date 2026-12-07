// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Cloudflare Turnstile. Optional on CE, enabled when TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set.
// The token is always verified on the server before the password is checked. If siteverify can't be reached, the
// request is rejected.
export function turnstileSiteKey(event: H3Event): string | undefined {
  return readEnv(event, 'TURNSTILE_SECRET_KEY') ? readEnv(event, 'TURNSTILE_SITE_KEY') : undefined
}

export async function verifyTurnstile(event: H3Event, token: unknown): Promise<boolean> {
  const secret = readEnv(event, 'TURNSTILE_SECRET_KEY')
  if (!secret || !readEnv(event, 'TURNSTILE_SITE_KEY')) return true
  if (typeof token !== 'string' || !token || token.length > 2048) return false
  try {
    const body = new FormData()
    body.set('secret', secret)
    body.set('response', token)
    const ip = clientIp(event)
    if (ip) body.set('remoteip', ip)
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })
    const data = await res.json() as { success?: boolean }
    return data.success === true
  }
  catch {
    return false
  }
}
