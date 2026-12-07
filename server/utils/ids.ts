// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// ULID: 48 bits of millisecond time and 80 random bits, in Crockford base32. Time-sortable and safe to display.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function ulid(now: number = Date.now()): string {
  if (!Number.isInteger(now) || now < 0 || now > 2 ** 48 - 1) throw new Error('Waktu ULID di luar jangkauan.')
  let time = ''
  let t = now
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time
    t = Math.floor(t / 32)
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let random = ''
  for (let i = 0; i < 16; i++) random += ALPHABET[bytes[i]! % 32]
  return time + random
}

export function ulidTime(id: string): number {
  let t = 0
  for (const ch of id.slice(0, 10)) {
    const v = ALPHABET.indexOf(ch)
    if (v < 0) throw new Error('Bukan ULID yang valid.')
    t = t * 32 + v
  }
  return t
}
