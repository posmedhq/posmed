// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Two-step verification with TOTP (RFC 6238): a 6-digit code every 30 seconds from Google Authenticator, Authy,
// or a similar app. The secret is stored encrypted, backup codes are only stored as hashes.
import { Secret, TOTP } from 'otpauth'
import { sha256Hex } from './secrets'

const PERIOD = 30
export const BACKUP_CODE_COUNT = 10

export function newTotpSecret(): string {
  return new Secret({ size: 20 }).base32
}

function totp(secretBase32: string, label = 'Posmed'): TOTP {
  return new TOTP({ issuer: 'Posmed', label, algorithm: 'SHA1', digits: 6, period: PERIOD, secret: Secret.fromBase32(secretBase32) })
}

export function totpUri(secretBase32: string, email: string): string {
  return totp(secretBase32, email).toString()
}

// A code that matches within a ±30 second window and hasn't been used before. Returns its time step to
// store, or null if it doesn't match or was already used.
export function verifyTotp(secretBase32: string, code: string, lastStep: number | null, now = Date.now()): number | null {
  const token = code.replace(/\s+/g, '')
  if (!/^\d{6}$/.test(token)) return null
  const delta = totp(secretBase32).validate({ token, timestamp: now, window: 1 })
  if (delta === null) return null
  const step = Math.floor(now / 1000 / PERIOD) + delta
  if (lastStep !== null && step <= lastStep) return null
  return step
}

export function totpAt(secretBase32: string, now: number): string {
  return totp(secretBase32).generate({ timestamp: now })
}

// Backup codes formatted xxxx-xxxx with no look-alike characters (0/o, 1/l), single use.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const normalize = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '')

export function generateBackupCodes(): string[] {
  return Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(8))
    const chars = [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('')
    return `${chars.slice(0, 4)}-${chars.slice(4)}`
  })
}

export async function hashBackupCodes(codes: string[]): Promise<string[]> {
  return Promise.all(codes.map(c => sha256Hex(normalize(c))))
}

// The hash list after the code is used, or null if the code isn't in the list.
export async function consumeBackupCode(hashes: string[], code: string): Promise<string[] | null> {
  const value = normalize(code)
  if (value.length !== 8) return null
  const hash = await sha256Hex(value)
  return hashes.includes(hash) ? hashes.filter(h => h !== hash) : null
}
