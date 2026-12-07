// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Password strength for the 4-bar meter. Lightweight and library-free, since zxcvbn is around 800 KB.
// The server (password-rules.ts) still decides what's accepted. This meter is only guidance while typing.
export type StrengthLevel = 0 | 1 | 2 | 3 | 4
export type StrengthReason = 'too_short' | 'too_common' | 'same_as_email' | null

export interface Strength {
  level: StrengthLevel
  reason: StrengthReason
}

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']

// How many characters are part of a sequence (abcd, 4321, qwer) or a repeat (aaaa).
function patternLength(lower: string): number {
  let hits = 0
  for (let i = 0; i + 3 <= lower.length; i++) {
    const part = lower.slice(i, i + 3)
    const repeated = part[0] === part[1] && part[1] === part[2]
    const sequence = SEQUENCES.some(s => s.includes(part) || s.includes([...part].reverse().join('')))
    if (repeated || sequence) hits++
  }
  return hits
}

export function passwordStrength(password: string, ctx: { email?: string, name?: string, common?: Set<string> } = {}): Strength {
  if (!password) return { level: 0, reason: null }
  const lower = password.toLowerCase()
  const length = [...password].length
  if (length < 8) return { level: 1, reason: 'too_short' }
  if (ctx.common?.has(lower) || /^(.)\1+$/.test(lower)) return { level: 1, reason: 'too_common' }
  const email = ctx.email?.toLowerCase().trim()
  const name = ctx.name?.toLowerCase().replace(/\s+/g, '')
  if ((email && (lower === email || lower === email.split('@')[0])) || (name && lower.replace(/\s+/g, '') === name)) {
    return { level: 1, reason: 'same_as_email' }
  }

  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d\s]/, /\s/].filter(re => re.test(password)).length
  let score = 0
  if (length >= 10) score++
  if (length >= 14) score++
  if (length >= 18) score++
  if (classes >= 3) score++
  if (classes >= 2 && length >= 12) score++
  score -= Math.min(2, Math.floor(patternLength(lower) / 2))

  // Meeting the minimum rules always gives at least level 2, level 4 needs a high score.
  const level: StrengthLevel = score >= 4 ? 4 : score >= 2 ? 3 : 2
  return { level, reason: null }
}
