// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { buildRequest, parseFrom, sendWith, EmailSendError } from '../../server/email/providers'
import { resetPasswordEmail } from '../../server/email/templates'

const msg = { to: 'tim@ohkokbisa.id', subject: 'Uji', html: '<p>Halo</p>', text: 'Halo' }
const base = { apiKey: 'KEY', from: 'Oh Kok Bisa <noreply@ohkokbisa.id>' }

describe('provider email', () => {
  it('membaca nama dan alamat pengirim', () => {
    expect(parseFrom('Oh Kok Bisa <noreply@ohkokbisa.id>')).toEqual({ name: 'Oh Kok Bisa', email: 'noreply@ohkokbisa.id' })
    expect(parseFrom('noreply@ohkokbisa.id')).toEqual({ email: 'noreply@ohkokbisa.id' })
  })

  it('setiap provider memakai alamat dan header autentikasinya sendiri', () => {
    const cases = [
      ['resend', 'https://api.resend.com/emails', 'authorization', 'Bearer KEY'],
      ['brevo', 'https://api.brevo.com/v3/smtp/email', 'api-key', 'KEY'],
      ['postmark', 'https://api.postmarkapp.com/email', 'x-postmark-server-token', 'KEY'],
      ['sendgrid', 'https://api.sendgrid.com/v3/mail/send', 'authorization', 'Bearer KEY'],
      ['mailersend', 'https://api.mailersend.com/v1/email', 'authorization', 'Bearer KEY'],
      ['mailtrap', 'https://send.api.mailtrap.io/api/send', 'authorization', 'Bearer KEY'],
      ['mailtrap-sandbox', 'https://sandbox.api.mailtrap.io/api/send/2715512', 'authorization', 'Bearer KEY'],
      ['mailgun', 'https://api.eu.mailgun.net/v3/mg.ohkokbisa.id/messages', 'authorization', `Basic ${btoa('api:KEY')}`],
    ] as const
    for (const [provider, url, header, value] of cases) {
      const req = buildRequest({ ...base, provider, domain: 'mg.ohkokbisa.id', region: 'eu', inbox: '2715512' }, msg)
      expect(req.url).toBe(url)
      expect((req.init.headers as Record<string, string>)[header]).toBe(value)
    }
    const brevo = JSON.parse(String(buildRequest({ ...base, provider: 'brevo' }, msg).init.body))
    expect(brevo).toMatchObject({ sender: { name: 'Oh Kok Bisa', email: 'noreply@ohkokbisa.id' }, to: [{ email: 'tim@ohkokbisa.id' }], htmlContent: '<p>Halo</p>' })
  })

  it('respons gagal dari provider jadi EmailSendError beserta isinya', async () => {
    const fail = (async () => new Response('domain not verified', { status: 403 })) as unknown as typeof fetch
    await expect(sendWith({ ...base, provider: 'resend' }, msg, fail)).rejects.toBeInstanceOf(EmailSendError)
  })

  it('template meng-escape isi dan menyertakan link di versi teks', () => {
    const m = resetPasswordEmail('id', 'a@b.c', { name: '<b>Andi</b>', link: 'https://posmed.contoh.id/reset-password/abc', minutes: 60 })
    expect(m.html).toContain('&lt;b&gt;Andi&lt;/b&gt;')
    expect(m.text).toContain('https://posmed.contoh.id/reset-password/abc')
  })

  it('logo diambil dari instance sendiri dan atribusi selalu ada', () => {
    const m = resetPasswordEmail('id', 'a@b.c', { name: 'Andi', link: 'https://posmed.contoh.id/reset-password/abc', minutes: 60 })
    expect(m.html).toContain('src="https://posmed.contoh.id/logo.png"')
    expect(m.html).toContain('Dibuat dengan Posmed')
    expect(m.html).toContain('Dikirim dari posmed.contoh.id')
    expect(m.text).toContain('Dibuat dengan Posmed')
  })

  it('versi Inggris memakai atribusi berbahasa Inggris', () => {
    const m = resetPasswordEmail('en', 'a@b.c', { name: 'Andi', link: 'http://localhost:3000/reset-password/abc', minutes: 60 })
    expect(m.html).toContain('src="http://localhost:3000/logo.png"')
    expect(m.html).toContain('Made with Posmed')
    expect(m.html).toContain('Sent from localhost:3000')
  })
})
