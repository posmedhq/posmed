// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { oauthStates } from '../db/schema'

// Random OAuth state stored server-side, single use and valid for 10 minutes, plus PKCE.
const STATE_TTL = 10 * 60 * 1000
const enc = new TextEncoder()
const b64url = (bytes: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// TikTok wants the challenge as a hex SHA256, not the standard base64url (tested Nov 2026).
export async function createOAuthState(event: H3Event, opts: { workspaceId: string, userId: string, platform: string, redirectTo: string, challenge?: 'base64url' | 'hex' }) {
  const state = randomToken(32)
  const codeVerifier = randomToken(48)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(codeVerifier)))
  const codeChallenge = opts.challenge === 'hex' ? [...digest].map(b => b.toString(16).padStart(2, '0')).join('') : b64url(digest)
  await getDb(event).insert(oauthStates).values({
    state,
    workspaceId: opts.workspaceId,
    userId: opts.userId,
    platform: opts.platform,
    purpose: 'connect',
    codeVerifier,
    redirectTo: opts.redirectTo,
    expiresAt: Date.now() + STATE_TTL,
  })
  return { state, codeChallenge }
}

// Marks the state used in one conditional update, so the same callback can't be processed twice.
export async function consumeOAuthState(event: H3Event, state: string) {
  if (!state || state.length > 100) return null
  const now = Date.now()
  const [row] = await getDb(event).update(oauthStates).set({ usedAt: now })
    .where(and(eq(oauthStates.state, state), isNull(oauthStates.usedAt), gt(oauthStates.expiresAt, now)))
    .returning()
  return row ?? null
}

// The post-callback destination is limited to paths on this site.
export function safeRedirect(value: string | null | undefined, fallback = '/accounts'): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : fallback
}
