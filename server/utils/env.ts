// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Reads env under the same name on every edition. On Workers values live in bindings (wrangler secret or [vars]),
// on Docker and in development they're in process.env.
export function readEnv(event: H3Event | undefined, name: string): string | undefined {
  const fromBinding = (event?.context as { cloudflare?: { env?: Record<string, unknown> } } | undefined)?.cloudflare?.env?.[name]
  const value = typeof fromBinding === 'string' ? fromBinding : globalThis.process?.env?.[name]
  return value?.trim() ? value.trim() : undefined
}

export const isWorkers = () => globalThis.navigator?.userAgent === 'Cloudflare-Workers'

// Posmed's public address for links in invites, emails, notifications, and the OAuth redirect URI.
// Order: POSMED_PUBLIC_URL if set, then the original request URL from Cloudflare (always https on Workers),
// then the request address on Node, using X-Forwarded-* only when POSMED_TRUST_PROXY=1.
export function publicOrigin(event: H3Event): string {
  const configured = readEnv(event, 'POSMED_PUBLIC_URL')
  if (configured) return new URL(configured).origin
  const cloudflare = (event.context as { cloudflare?: { url?: URL | string, request?: Request } }).cloudflare
  const fromCloudflare = cloudflare?.url ?? cloudflare?.request?.url
  if (fromCloudflare) return new URL(String(fromCloudflare)).origin
  const trust = readEnv(event, 'POSMED_TRUST_PROXY') === '1'
  return getRequestURL(event, { xForwardedHost: trust, xForwardedProto: trust }).origin
}

// The public origin only when it can't come from the request headers: POSMED_PUBLIC_URL, or the request URL on
// Workers (Cloudflare routes by hostname, so a forged Host never reaches this Worker). On Docker without
// POSMED_PUBLIC_URL this is null, because Host and X-Forwarded-Host are whatever the client sent. Use it for links
// in emails that someone else can trigger, like password resets.
export function trustedOrigin(event: H3Event): string | null {
  const configured = readEnv(event, 'POSMED_PUBLIC_URL')
  if (configured) return new URL(configured).origin
  const cloudflare = (event.context as { cloudflare?: { url?: URL | string, request?: Request } }).cloudflare
  const fromCloudflare = cloudflare?.url ?? cloudflare?.request?.url
  return fromCloudflare ? new URL(String(fromCloudflare)).origin : null
}
