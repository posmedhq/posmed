// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// PBKDF2-SHA256 password hashing via WebCrypto, so one codebase runs on Workers and Node.
// Versioned format `pbkdf2_sha256$iterasi$salt$hash` (base64url), so iterations can be raised later
// by rehashing when the user signs in. Workers rejects more than 100,000 iterations.
// The pepper from env is mixed in via HMAC before PBKDF2, so database hashes are useless without the env.
export const PASSWORD_ITERATIONS = 100_000
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 256
const PREFIX = 'pbkdf2_sha256'

const enc = new TextEncoder()
const b64url = (bytes: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

async function peppered(password: string, pepper: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(password.normalize('NFKC'))))
}

async function derive(password: string, pepper: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array<ArrayBuffer>> {
  const material = await crypto.subtle.importKey('raw', await peppered(password, pepper), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, 256)
  return new Uint8Array(bits)
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

export async function hashPassword(password: string, pepper: string, iterations = PASSWORD_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derive(password, pepper, salt, iterations)
  return `${PREFIX}$${iterations}$${b64url(salt)}$${b64url(hash)}`
}

export interface VerifyResult {
  ok: boolean
  // True when the hash uses old iterations and should be rebuilt after a successful login.
  needsRehash: boolean
}

export async function verifyPassword(password: string, stored: string, pepper: string): Promise<VerifyResult> {
  const [prefix, iter, salt, hash] = stored.split('$')
  const iterations = Number(iter)
  if (prefix !== PREFIX || !Number.isInteger(iterations) || iterations < 1 || !salt || !hash) {
    return { ok: false, needsRehash: false }
  }
  const actual = await derive(password, pepper, fromB64url(salt), iterations)
  const ok = equal(actual, fromB64url(hash))
  return { ok, needsRehash: ok && iterations < PASSWORD_ITERATIONS }
}

// Used when the email isn't found, so response time is the same and nobody can tell whether the account exists.
let dummyHash: Promise<string> | undefined
export async function burnPasswordTime(password: string, pepper: string): Promise<void> {
  dummyHash ??= hashPassword('posmed-dummy-password', pepper)
  await verifyPassword(password, await dummyHash, pepper)
}
