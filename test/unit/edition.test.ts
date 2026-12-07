// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cloudMigrationsDir, parseEdition, resolveCloudLayer } from '../../shared/edition'

describe('parseEdition', () => {
  it('default ce kalau kosong', () => {
    expect(parseEdition(undefined)).toBe('ce')
  })

  it('menerima ce dan cloud tanpa peduli huruf besar dan spasi', () => {
    expect(parseEdition(' Cloud ')).toBe('cloud')
    expect(parseEdition('CE')).toBe('ce')
  })

  it('menolak nilai lain', () => {
    expect(() => parseEdition('community')).toThrow(/tidak dikenal/)
  })
})

describe('resolveCloudLayer', () => {
  it('ce tanpa layer', () => {
    expect(resolveCloudLayer('ce', undefined)).toEqual([])
  })

  it('ce menolak layer cloud', () => {
    expect(() => resolveCloudLayer('ce', '../posmed-cloud')).toThrow(/hanya boleh/)
  })

  it('cloud wajib menyertakan layer', () => {
    expect(() => resolveCloudLayer('cloud', undefined)).toThrow(/butuh POSMED_CLOUD_LAYER/)
    expect(resolveCloudLayer('cloud', '../posmed-cloud')).toEqual(['../posmed-cloud'])
  })
})

describe('cloudMigrationsDir', () => {
  it('hanya untuk cloud dengan folder migrasi', () => {
    const layer = mkdtempSync(join(tmpdir(), 'posmed-layer-'))
    expect(cloudMigrationsDir('ce', undefined)).toBeNull()
    expect(cloudMigrationsDir('cloud', layer)).toBeNull()
    mkdirSync(join(layer, 'server/db/migrations'), { recursive: true })
    expect(cloudMigrationsDir('cloud', layer)).toBe(join(layer, 'server/db/migrations'))
  })
})
