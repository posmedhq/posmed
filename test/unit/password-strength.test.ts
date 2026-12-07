// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { passwordStrength } from '../../app/utils/password-strength'

const common = new Set(['password1', 'bismillah'])

describe('meter kekuatan password', () => {
  it('kosong tidak menampilkan batang', () => {
    expect(passwordStrength('')).toEqual({ level: 0, reason: null })
  })

  it('satu batang untuk yang ditolak server', () => {
    expect(passwordStrength('abc12')).toEqual({ level: 1, reason: 'too_short' })
    expect(passwordStrength('Password1', { common })).toEqual({ level: 1, reason: 'too_common' })
    expect(passwordStrength('budi.santoso', { email: 'budi.santoso@contoh.id' })).toEqual({ level: 1, reason: 'same_as_email' })
  })

  it('makin panjang dan beragam makin kuat', () => {
    expect(passwordStrength('kopisusu').level).toBe(2)
    expect(passwordStrength('Kopi susu pagi7').level).toBe(4)
    expect(passwordStrength('kopi susu pagi hari').level).toBeGreaterThanOrEqual(3)
  })

  it('deretan mudah ditebak menurunkan skor', () => {
    expect(passwordStrength('abcd1234efgh').level).toBeLessThan(passwordStrength('kxmr7tqzw2pl').level)
  })
})
