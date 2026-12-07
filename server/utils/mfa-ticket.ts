// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Temporary ticket between the password step and the 2FA code step. An httpOnly cookie holds the user, expiry,
// and the "remember device" choice, HMAC-signed with the encryption key. The session is only created after a
// correct code.
export const MFA_COOKIE = 'posmed_mfa'
const TTL = 5 * 60 * 1000

const enc = new TextEncoder()
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function sign(payload: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(`mfa-ticket:${key}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(payload))))
}

export async function createMfaTicket(userId: string, remember: boolean, key: string, now = Date.now()): Promise<string> {
  const payload = `${userId}.${now + TTL}.${remember ? 1 : 0}`
  return `${payload}.${await sign(payload, key)}`
}

export async function readMfaTicket(value: string | undefined, key: string, now = Date.now()): Promise<{ userId: string, remember: boolean } | null> {
  if (!value || value.length > 300) return null
  const parts = value.split('.')
  if (parts.length !== 4) return null
  const [userId, exp, remember, signature] = parts as [string, string, string, string]
  const payload = `${userId}.${exp}.${remember}`
  if (!timingSafeEqualText(signature, await sign(payload, key))) return null
  if (!(Number(exp) > now)) return null
  return { userId, remember: remember === '1' }
}

export function setMfaCookie(event: H3Event, ticket: string): void {
  setCookie(event, MFA_COOKIE, ticket, { httpOnly: true, secure: !import.meta.dev, sameSite: 'lax', path: '/', maxAge: TTL / 1000 })
}

export function clearMfaCookie(event: H3Event): void {
  deleteCookie(event, MFA_COOKIE, { httpOnly: true, secure: !import.meta.dev, sameSite: 'lax', path: '/' })
}

// Compares two strings without returning early on the first difference.
function timingSafeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
