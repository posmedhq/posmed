// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { parseRange } from '../../server/utils/range'

describe('parseRange', () => {
  const size = 100
  it('tanpa header berarti seluruh file', () => {
    expect(parseRange(undefined, size)).toBeNull()
  })
  it('rentang tertutup, dipotong di ukuran file', () => {
    expect(parseRange('bytes=10-19', size)).toEqual({ start: 10, end: 19 })
    expect(parseRange('bytes=90-500', size)).toEqual({ start: 90, end: 99 })
  })
  it('rentang terbuka dibatasi chunk', () => {
    expect(parseRange('bytes=0-', size, 30)).toEqual({ start: 0, end: 29 })
    expect(parseRange('bytes=80-', size, 30)).toEqual({ start: 80, end: 99 })
  })
  it('akhiran mengambil byte terakhir', () => {
    expect(parseRange('bytes=-10', size)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=-500', size)).toEqual({ start: 0, end: 99 })
  })
  it('rentang tidak sah atau di luar file', () => {
    expect(parseRange('bytes=100-', size)).toBe('invalid')
    expect(parseRange('bytes=20-10', size)).toBe('invalid')
    expect(parseRange('bytes=-', size)).toBe('invalid')
    expect(parseRange('items=0-1', size)).toBe('invalid')
    expect(parseRange('bytes=0-1,5-6', size)).toBe('invalid')
  })
})
