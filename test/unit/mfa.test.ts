// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { consumeBackupCode, generateBackupCodes, hashBackupCodes, newTotpSecret, totpAt, totpUri, verifyTotp } from '../../server/utils/mfa'
import { createMfaTicket, readMfaTicket } from '../../server/utils/mfa-ticket'

const now = Date.UTC(2026, 10, 6, 9, 0, 0)

describe('TOTP', () => {
  const secret = newTotpSecret()

  it('URI untuk QR berisi issuer Posmed dan email', () => {
    const uri = totpUri(secret, 'addin@contoh.id')
    expect(uri).toMatch(/^otpauth:\/\/totp\/Posmed:addin%40contoh\.id\?/)
    expect(uri).toContain(`secret=${secret}`)
  })

  it('kode saat ini dan selisih 30 detik diterima, yang lebih jauh ditolak', () => {
    expect(verifyTotp(secret, totpAt(secret, now), null, now)).not.toBeNull()
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), null, now)).not.toBeNull()
    expect(verifyTotp(secret, totpAt(secret, now - 120_000), null, now)).toBeNull()
    expect(verifyTotp(secret, '12345', null, now)).toBeNull()
  })

  it('kode yang sudah dipakai tidak bisa dipakai lagi', () => {
    const code = totpAt(secret, now)
    const step = verifyTotp(secret, code, null, now)!
    expect(verifyTotp(secret, code, step, now)).toBeNull()
    expect(verifyTotp(secret, totpAt(secret, now + 30_000), step, now + 30_000)).toBe(step + 1)
  })

  it('spasi di tengah kode diabaikan', () => {
    const code = totpAt(secret, now)
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, null, now)).not.toBeNull()
  })
})

describe('kode cadangan', () => {
  it('10 kode unik berformat xxxx-xxxx', () => {
    const codes = generateBackupCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/)
  })

  it('sekali pakai, huruf besar dan tanpa tanda hubung tetap diterima', async () => {
    const codes = generateBackupCodes()
    const hashes = await hashBackupCodes(codes)
    const rest = await consumeBackupCode(hashes, codes[3]!.toUpperCase().replace('-', ''))
    expect(rest).toHaveLength(9)
    expect(await consumeBackupCode(rest!, codes[3]!)).toBeNull()
    expect(await consumeBackupCode(hashes, 'salah-kode')).toBeNull()
  })
})

describe('tiket login 2FA', () => {
  const key = 'kunci-uji'

  it('dibaca kembali dengan user dan pilihan ingat perangkat', async () => {
    const ticket = await createMfaTicket('01USER', true, key, now)
    expect(await readMfaTicket(ticket, key, now + 60_000)).toEqual({ userId: '01USER', remember: true })
  })

  it('ditolak kalau diubah, kunci berbeda, atau lewat 5 menit', async () => {
    const ticket = await createMfaTicket('01USER', false, key, now)
    expect(await readMfaTicket(ticket.replace('01USER', '01LAIN'), key, now)).toBeNull()
    expect(await readMfaTicket(ticket.replace('.0.', '.1.'), key, now)).toBeNull()
    expect(await readMfaTicket(ticket, 'kunci-lain', now)).toBeNull()
    expect(await readMfaTicket(ticket, key, now + 5 * 60_000 + 1)).toBeNull()
  })
})
