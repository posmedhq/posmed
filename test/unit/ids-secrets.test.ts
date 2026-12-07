// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { ulid, ulidTime } from '../../server/utils/ids'
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from '../../server/utils/secrets'

const key = Buffer.alloc(32, 7).toString('base64')

describe('ulid', () => {
  it('26 karakter Crockford base32 dan waktunya bisa dibaca ulang', () => {
    const id = ulid(1_793_836_800_000)
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(ulidTime(id)).toBe(1_793_836_800_000)
  })

  it('urut sesuai waktu saat diurutkan sebagai teks', () => {
    const ids = [ulid(3_000), ulid(1_000), ulid(2_000)]
    expect([...ids].sort().map(ulidTime)).toEqual([1_000, 2_000, 3_000])
  })

  it('bagian acak berbeda walau di milidetik yang sama', () => {
    expect(new Set(Array.from({ length: 1000 }, () => ulid(5))).size).toBe(1000)
  })
})

describe('secrets', () => {
  it('enkripsi dan dekripsi bolak-balik, dengan IV berbeda tiap kali', async () => {
    const a = await encryptSecret('rahasia 🚀', key)
    const b = await encryptSecret('rahasia 🚀', key)
    expect(a).toMatch(/^v1:[\w-]+:[\w-]+$/)
    expect(a).not.toBe(b)
    expect(await decryptSecret(a, key)).toBe('rahasia 🚀')
  })

  it('menolak kunci yang salah, data yang diubah, dan versi tidak dikenal', async () => {
    const enc = await encryptSecret('x', key)
    await expect(decryptSecret(enc, Buffer.alloc(32, 8).toString('base64'))).rejects.toThrow()
    const [v, iv, ct] = enc.split(':')
    await expect(decryptSecret(`${v}:${iv}:${ct!.slice(0, -2)}AA`, key)).rejects.toThrow()
    await expect(decryptSecret(`v9:${iv}:${ct}`, key)).rejects.toThrow(/tidak dikenal/)
  })

  it('menolak kunci yang bukan 32 byte', async () => {
    await expect(encryptSecret('x', Buffer.alloc(16).toString('base64'))).rejects.toThrow(/32 byte/)
  })

  it('sha256Hex dan randomToken', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(randomToken()).toMatch(/^[\w-]{43}$/)
    expect(randomToken()).not.toBe(randomToken())
  })
})
