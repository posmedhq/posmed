// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { telegramText } from '../../server/notifications/telegram'

const NOW = Date.UTC(2026, 11, 1, 0, 0)
const HOUR = 3_600_000

describe('pesan Telegram TikTok inbox', () => {
  it('caption siap salin dalam code, dengan sisa waktu sebelum kedaluwarsa', () => {
    const text = telegramText('awaiting_manual', { title: 'Es batu', platform: 'tiktok', channel: '@akun', caption: 'Kenapa <bening>? #sains', expiresAt: NOW + 24 * HOUR }, 'id', null, NOW)
    expect(text).toContain('📥 <b>Siap di inbox, tinggal tap Post</b> · TikTok')
    expect(text).toContain('dalam 24 jam')
    expect(text).toContain('<code>Kenapa &lt;bening&gt;? #sains</code>')
  })

  it('pengingat memakai judul berbeda dan menghitung sisa jam', () => {
    const text = telegramText('awaiting_manual', { title: 'Es batu', platform: 'tiktok', reminder: 2, expiresAt: NOW + 4 * HOUR }, 'en', null, NOW)
    expect(text).toContain('⏰ <b>Reminder: video still in inbox</b> · TikTok')
    expect(text).toContain('within 4 hours')
    expect(text).not.toContain('<code>')
  })
})
