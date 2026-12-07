// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Encryption for secrets in the database, and token hashing. Encrypted format is `v1:iv:ciphertext` in base64url,
// so the key can be rotated later with a new version. The key is 32 bytes in base64.
const VERSION = 'v1'

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

async function importKey(keyB64: string): Promise<CryptoKey> {
  const raw = fromB64url(keyB64.trim())
  if (raw.length !== 32) throw new Error('Kunci enkripsi harus 32 byte dalam base64.')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encryptSecret(plain: string, keyB64: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(keyB64), new TextEncoder().encode(plain))
  return `${VERSION}:${b64url(iv)}:${b64url(new Uint8Array(ct))}`
}

export async function decryptSecret(value: string, keyB64: string): Promise<string> {
  const [version, iv, ct] = value.split(':')
  if (version !== VERSION || !iv || !ct) throw new Error('Format rahasia tidak dikenal.')
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await importKey(keyB64), fromB64url(ct))
  return new TextDecoder().decode(plain)
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Random token for session cookies and single-use links. Only its sha256Hex is stored in the database.
export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)))
}
