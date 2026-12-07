// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { hashPassword, PASSWORD_ITERATIONS, verifyPassword } from '../../server/utils/password'
import { passwordProblem } from '../../server/utils/password-rules'

const PEPPER = 'pepper-uji'

describe('hash password', () => {
  it('memakai format berversi dan 100.000 iterasi', async () => {
    const hash = await hashPassword('kuda-laut-terbang-99', PEPPER)
    expect(hash).toMatch(/^pbkdf2_sha256\$100000\$[\w-]+\$[\w-]+$/)
    expect(PASSWORD_ITERATIONS).toBe(100_000)
  })

  it('cocok dengan password yang benar saja', async () => {
    const hash = await hashPassword('kuda-laut-terbang-99', PEPPER)
    expect(await verifyPassword('kuda-laut-terbang-99', hash, PEPPER)).toEqual({ ok: true, needsRehash: false })
    expect((await verifyPassword('kuda-laut-terbang-98', hash, PEPPER)).ok).toBe(false)
  })

  it('tidak cocok kalau pepper berbeda', async () => {
    const hash = await hashPassword('kuda-laut-terbang-99', PEPPER)
    expect((await verifyPassword('kuda-laut-terbang-99', hash, 'pepper-lain')).ok).toBe(false)
  })

  it('salt acak, hash password yang sama selalu berbeda', async () => {
    expect(await hashPassword('kuda-laut-terbang-99', PEPPER)).not.toBe(await hashPassword('kuda-laut-terbang-99', PEPPER))
  })

  it('meminta hash ulang kalau iterasi lama', async () => {
    const old = await hashPassword('kuda-laut-terbang-99', PEPPER, 10_000)
    expect(await verifyPassword('kuda-laut-terbang-99', old, PEPPER)).toEqual({ ok: true, needsRehash: true })
  })

  it('menolak format yang tidak dikenal', async () => {
    expect((await verifyPassword('apa saja', 'bcrypt$12$abc', PEPPER)).ok).toBe(false)
    expect((await verifyPassword('apa saja', '', PEPPER)).ok).toBe(false)
  })
})

describe('aturan password', () => {
  it('minimal 8 karakter', () => {
    expect(passwordProblem('pndk12')).toBe('too_short')
    expect(passwordProblem('kudalaut7')).toBeNull()
  })

  it('menolak password umum dan karakter berulang', () => {
    expect(passwordProblem('123456789012')).toBe('too_common')
    expect(passwordProblem('Qwertyuiop123')).toBe('too_common')
    expect(passwordProblem('password1')).toBe('too_common')
    expect(passwordProblem('Bismillah')).toBe('too_common')
    expect(passwordProblem('aaaaaaaaaaaaaa')).toBe('too_common')
  })

  it('menolak password yang sama dengan email atau nama', () => {
    expect(passwordProblem('akhul.syaifudin', { email: 'akhul.syaifudin@contoh.id' })).toBe('same_as_email')
    expect(passwordProblem('Akhul Syaifudin', { name: 'akhul syaifudin' })).toBe('same_as_email')
  })
})
