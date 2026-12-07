// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Auth form input validation. User-facing messages are translated in the app from the error code.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null
}

export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  return text && text.length <= max ? text : null
}

export function validTimezone(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 64) return null
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return value
  }
  catch {
    return null
  }
}

let warned = false
// The pepper is required in production. In development there's a fallback so `pnpm dev` just works,
// and hashes made with this value must never be moved to a real server.
export function passwordPepper(event: H3Event): string {
  const pepper = readEnv(event, 'PASSWORD_PEPPER')
  if (pepper) return pepper
  if (import.meta.dev) {
    if (!warned) console.warn('[posmed] PASSWORD_PEPPER belum diisi, memakai nilai cadangan pengembangan.')
    warned = true
    return 'posmed-dev-pepper-jangan-dipakai-di-produksi'
  }
  throw apiError(500, 'server_misconfigured', { missing: 'PASSWORD_PEPPER' })
}

let warnedKey = false

// The key must be base64 that decodes to exactly 32 bytes, like the output of `openssl rand -base64 32`.
export function validEncryptionKey(key: string): boolean {
  const text = key.trim()
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(text)) return false
  try {
    return atob(text.replace(/-/g, '+').replace(/_/g, '/')).length === 32
  }
  catch {
    return false
  }
}
// 32-byte encryption key (base64) for secrets in the database, for example 2FA secrets and platform tokens.
// Required in production and must never change. In development there's a fallback so `pnpm dev` just works.
export function encryptionKey(event: H3Event): string {
  const key = readEnv(event, 'ENCRYPTION_KEY')
  if (key) {
    if (validEncryptionKey(key)) return key
    console.error('[posmed] ENCRYPTION_KEY harus 32 byte dalam base64 (44 karakter). Buat dengan: openssl rand -base64 32')
    throw apiError(500, 'server_misconfigured', { invalid: 'ENCRYPTION_KEY' })
  }
  if (import.meta.dev) {
    if (!warnedKey) console.warn('[posmed] ENCRYPTION_KEY belum diisi, memakai nilai cadangan pengembangan.')
    warnedKey = true
    return 'cG9zbWVkLWRldi1rZXktamFuZ2FuLWRpcGFrYWktISE='
  }
  throw apiError(500, 'server_misconfigured', { missing: 'ENCRYPTION_KEY' })
}

export const LOCALES = ['id', 'en'] as const
export type Locale = (typeof LOCALES)[number]

export function validLocale(value: unknown): Locale | null {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value) ? value as Locale : null
}
