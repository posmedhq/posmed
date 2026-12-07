// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { validEncryptionKey } from '../../server/utils/auth-input'

describe('validEncryptionKey', () => {
  it('menerima hasil openssl rand -base64 32', () => {
    expect(validEncryptionKey('q3Jk9m2X1y7pZ0aBcDeFgHiJkLmNoPqRsTuVwXyZ012=')).toBe(true)
    expect(validEncryptionKey('  cG9zbWVkLWRldi1rZXktamFuZ2FuLWRpcGFrYWktISE=\n')).toBe(true)
  })

  it('menolak kata biasa, hex, dan panjang yang salah', () => {
    expect(validEncryptionKey('kalkulus')).toBe(false)
    expect(validEncryptionKey('a'.repeat(64))).toBe(false)
    expect(validEncryptionKey('cG9zbWVk')).toBe(false)
    expect(validEncryptionKey('ada spasi di tengah=')).toBe(false)
  })
})
