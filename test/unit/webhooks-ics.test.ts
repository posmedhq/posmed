// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildPayload, parseEvents, signPayload, webhookUrlProblem } from '../../server/webhooks/deliver'
import { buildCalendar, foldLine, icsText, targetEvent } from '../../server/calendar/ics'

describe('alamat webhook', () => {
  it('hanya https ke alamat publik', () => {
    expect(webhookUrlProblem('https://hooks.contoh.id/posmed')).toBeNull()
    expect(webhookUrlProblem('http://hooks.contoh.id/posmed')).toBe('https_required')
    expect(webhookUrlProblem('bukan url')).toBe('invalid_url')
    expect(webhookUrlProblem('https://user:pass@contoh.id/')).toBe('invalid_url')
    for (const host of ['localhost', '127.0.0.1', '10.0.0.5', '172.20.1.1', '192.168.1.10', '169.254.169.254', '100.64.0.1', '[::1]', '[fd00::1]', 'db.internal', 'nas.local'])
      expect(webhookUrlProblem(`https://${host}/x`), host).toBe('private_address')
    expect(webhookUrlProblem('https://172.32.0.1/x')).toBeNull()
  })

  it('POSMED_WEBHOOK_ALLOW_PRIVATE membolehkan http dan alamat lokal', () => {
    expect(webhookUrlProblem('http://127.0.0.1:4000/hook', true)).toBeNull()
    expect(webhookUrlProblem('ftp://127.0.0.1/hook', true)).toBe('https_required')
  })

  it('daftar event yang tidak dikenal dibuang', () => {
    expect(parseEvents('["target.published","x","target.failed"]')).toEqual(['target.published', 'target.failed'])
    expect(parseEvents('rusak')).toEqual([])
  })
})

describe('tanda tangan webhook', () => {
  it('HMAC SHA-256 dari "<t>.<body>", sama dengan cara memeriksanya di Node', async () => {
    const body = JSON.stringify(buildPayload('01ABC', 'ping', Date.UTC(2026, 10, 10), {}))
    const header = await signPayload('whsec_rahasia', body, 1794268800)
    const expected = createHmac('sha256', 'whsec_rahasia').update(`1794268800.${body}`).digest('hex')
    expect(header).toBe(`t=1794268800,v1=${expected}`)
  })

  it('payload membawa versi, id, event, dan waktu ISO', () => {
    expect(buildPayload('01ABC', 'target.published', Date.UTC(2026, 10, 10, 1, 2, 3), { target_id: 't' }))
      .toEqual({ version: 1, id: '01ABC', event: 'target.published', created_at: '2026-11-10T01:02:03.000Z', data: { target_id: 't' } })
  })
})

describe('iCalendar', () => {
  it('escape teks sesuai RFC 5545', () => {
    expect(icsText('a;b,c\\d\ne')).toBe(String.raw`a\;b\,c\\d\ne`)
  })

  it('baris panjang dilipat per 75 byte tanpa memotong karakter UTF-8', () => {
    const line = `SUMMARY:${'é'.repeat(60)}`
    const folded = foldLine(line)
    const enc = new TextEncoder()
    for (const part of folded.split('\r\n')) expect(enc.encode(part).length).toBeLessThanOrEqual(75)
    expect(folded.split('\r\n').map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(line)
    expect(foldLine('SUMMARY:pendek')).toBe('SUMMARY:pendek')
  })

  it('satu event per target, status di judul, waktu UTC, baris diakhiri CRLF', () => {
    const event = targetEvent({
      id: 't1', contentId: 'c1', platform: 'youtube', status: 'scheduled', scheduledAt: Date.UTC(2026, 10, 12, 0, 0),
      title: 'Kenapa es batu bening?', channel: { handle: 'ohkokbisa', displayName: 'Oh Kok Bisa' }, brand: { name: 'Oh Kok Bisa' },
      platformPostUrl: null, lastError: null, publishedAt: null,
    }, { locale: 'id', origin: 'https://posmed.contoh.id', host: 'posmed.contoh.id' })
    expect(event).toMatchObject({ uid: 't1@posmed.contoh.id', title: '[Terjadwal] Kenapa es batu bening? · YouTube @ohkokbisa', url: 'https://posmed.contoh.id/video/c1', cancelled: false })
    const ics = buildCalendar({ name: 'Posmed · HP', now: Date.UTC(2026, 10, 10), events: [event] })
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('\r\nDTSTART:20261112T000000Z\r\nDTEND:20261112T001500Z\r\n')
    expect(ics).toContain('SUMMARY:[Terjadwal] Kenapa es batu bening? · YouTube @ohkokbisa')
    expect(ics).not.toMatch(/[^\r]\n/)
  })

  it('target batal ditandai CANCELLED, yang tayang memakai jam tayangnya', () => {
    const base = { id: 't', contentId: 'c', platform: 'tiktok', scheduledAt: 1000, title: null, channel: null, brand: null, platformPostUrl: null, lastError: null, publishedAt: null }
    expect(targetEvent({ ...base, status: 'cancelled' }, { locale: 'en', origin: null, host: 'posmed' })).toMatchObject({ cancelled: true, title: '[Cancelled] Untitled · TikTok', url: null })
    expect(targetEvent({ ...base, status: 'published', publishedAt: 5000, platformPostUrl: 'https://tiktok.com/@a/video/1' }, { locale: 'en', origin: null, host: 'posmed' }))
      .toMatchObject({ start: 5000, url: 'https://tiktok.com/@a/video/1' })
  })
})

describe('host jaringan internal', () => {
  it('nama layanan Docker satu label juga dianggap internal', async () => {
    const { isPrivateHost } = await import('../../server/utils/private-host')
    for (const h of ['minio', 'db', 'redis.', '127.0.0.1', '[::1]', '64:ff9b::7f00:1', 'metadata.google.internal'])
      expect(isPrivateHost(h), h).toBe(true)
    for (const h of ['hooks.contoh.id', 's3.ap-southeast-1.amazonaws.com', '8.8.8.8'])
      expect(isPrivateHost(h), h).toBe(false)
  })

  it('CR tunggal di teks iCal tidak memecah baris', () => {
    expect(icsText('judul\rATTACH:x')).toBe('judul\\nATTACH:x')
  })
})
