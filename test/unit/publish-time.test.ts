// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { todayIn, validDate, zonedToUtc } from '../../server/publishing/time'

describe('waktu tayang', () => {
  it('jam lokal brand diubah ke UTC sesuai zonanya', () => {
    expect(zonedToUtc('2026-11-10', '07:00', 'Asia/Jakarta')).toBe(Date.UTC(2026, 10, 10, 0, 0))
    expect(zonedToUtc('2026-11-10', '07:00', 'Asia/Makassar')).toBe(Date.UTC(2026, 10, 9, 23, 0))
    expect(zonedToUtc('2026-11-10', '00:30', 'Asia/Jayapura')).toBe(Date.UTC(2026, 10, 9, 15, 30))
  })

  it('zona dengan jam musim panas tetap benar', () => {
    // New York is on EDT (UTC-4) in July and EST (UTC-5) in November.
    expect(zonedToUtc('2026-07-01', '09:00', 'America/New_York')).toBe(Date.UTC(2026, 6, 1, 13, 0))
    expect(zonedToUtc('2026-11-10', '09:00', 'America/New_York')).toBe(Date.UTC(2026, 10, 10, 14, 0))
  })

  it('tanggal hari ini mengikuti zona waktu, bukan UTC', () => {
    const lateUtc = Date.UTC(2026, 10, 9, 18, 0) // 10 Nov 01.00 WIB
    expect(todayIn('Asia/Jakarta', lateUtc)).toBe('2026-11-10')
    expect(todayIn('UTC', lateUtc)).toBe('2026-11-09')
  })

  it('tanggal tidak valid ditolak', () => {
    expect(validDate('2026-02-29')).toBeNull()
    expect(validDate('2028-02-29')).toBe('2028-02-29')
    expect(validDate('10/11/2026')).toBeNull()
  })
})
