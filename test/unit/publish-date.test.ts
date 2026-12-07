// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { defaultPublishDate, soonTime } from '../../app/utils/contents'

const TZ = 'Asia/Jakarta'
// 8 Nov 2026 07.24 WIB.
const NOW = Date.UTC(2026, 10, 8, 0, 24)

describe('tanggal tayang bawaan', () => {
  it('hari ini kalau semua jam bawaan masih di depan', () => {
    expect(defaultPublishDate(TZ, ['09:00', '19:30'], NOW)).toBe('2026-11-08')
  })

  it('besok kalau ada jam bawaan yang sudah lewat atau kurang dari 5 menit lagi', () => {
    expect(defaultPublishDate(TZ, ['07:00', '19:30'], NOW)).toBe('2026-11-09')
    expect(defaultPublishDate(TZ, ['07:27'], NOW)).toBe('2026-11-09')
  })

  it('pergantian bulan dihitung benar', () => {
    expect(defaultPublishDate(TZ, ['07:00'], Date.UTC(2026, 10, 30, 3, 0))).toBe('2026-12-01')
  })
})

describe('jam usulan satu jam untuk semua', () => {
  it('sekarang + 30 menit, dibulatkan ke 5 menit', () => {
    expect(soonTime(TZ, NOW)).toBe('07:55')
    expect(soonTime(TZ, Date.UTC(2026, 10, 8, 13, 45))).toBe('21:15')
  })
})
