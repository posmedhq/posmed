// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { slugify } from '../../server/utils/slug'
import { safeNext } from '../../app/composables/useAuth'
import { describeUserAgent } from '../../app/utils/device'

describe('slugify', () => {
  it('huruf kecil dan tanda hubung', () => {
    expect(slugify('Ohkokbisa Studio')).toBe('ohkokbisa-studio')
    expect(slugify('  Kopi & Teh  Nusantara!! ')).toBe('kopi-teh-nusantara')
    expect(slugify('Café Déjà')).toBe('cafe-deja')
  })

  it('nama tanpa huruf atau angka menjadi workspace', () => {
    expect(slugify('***')).toBe('workspace')
  })
})

describe('safeNext', () => {
  it('hanya menerima path di situs ini', () => {
    expect(safeNext('/settings/sessions')).toBe('/settings/sessions')
    expect(safeNext('//jahat.id')).toBe('/')
    expect(safeNext('/\\jahat.id')).toBe('/')
    expect(safeNext('https://jahat.id')).toBe('/')
    expect(safeNext(undefined)).toBe('/')
  })
})

describe('describeUserAgent', () => {
  it('mengenali browser dan sistem operasi umum', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toEqual({ browser: 'Chrome', os: 'Windows' })
    expect(describeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toEqual({ browser: 'Safari', os: 'iOS' })
    expect(describeUserAgent('curl/8.18.0')).toBeNull()
  })
})
