// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Password rules for sign-up, setup and password change. Kept apart from password.ts so the password reset
// script can use the same hashing code without loading the common password list.
// At least 8 characters to keep it easy for regular users. What covers the weakness is the common password list
// (NCSC's top 20,000 with 8+ characters), login rate limiting, the pepper, and 2FA later.
import commonPasswords from '../data/common-passwords.json'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './password'

const COMMON = new Set(commonPasswords as string[])

export type PasswordProblem = 'too_short' | 'too_long' | 'too_common' | 'same_as_email'

// The old password at login isn't checked here.
export function passwordProblem(password: string, context: { email?: string, name?: string } = {}): PasswordProblem | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) return 'too_short'
  if (password.length > PASSWORD_MAX_LENGTH) return 'too_long'
  const lower = password.toLowerCase()
  if (COMMON.has(lower) || /^(.)\1+$/.test(lower)) return 'too_common'
  const email = context.email?.toLowerCase()
  if (email && (lower === email || lower === email.split('@')[0])) return 'same_as_email'
  const name = context.name?.toLowerCase().replace(/\s+/g, '')
  if (name && lower.replace(/\s+/g, '') === name) return 'same_as_email'
  return null
}
