// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { contentForTarget, parseTargetText, targetTextJson } from '../../server/publishing/target-text'
import { reelCaption } from '../../server/publishing/instagram'
import { videoResource } from '../../server/publishing/youtube'

const content = { title: 'Judul utama', text: 'Teks utama', hashtags: '#ohkokbisa', platformJson: JSON.stringify({ youtube: { caption: 'Deskripsi YouTube' }, tiktok: { privacy: 'SELF_ONLY' } }) }

describe('teks per akun', () => {
  it('teks akun menimpa teks platform, pengaturan lain tetap', () => {
    const c = contentForTarget(content, { platform: 'youtube', textJson: JSON.stringify({ title: 'Judul JITI' }) })
    expect(JSON.parse(c.platformJson!)).toEqual({ youtube: { caption: 'Deskripsi YouTube', title: 'Judul JITI' }, tiktok: { privacy: 'SELF_ONLY' } })
    const r = videoResource(c as never, null)
    expect(r.snippet).toMatchObject({ title: 'Judul JITI', description: 'Deskripsi YouTube' })
  })

  it('tanpa teks akun, konten tidak berubah', () => {
    expect(contentForTarget(content, { platform: 'instagram', textJson: null })).toBe(content)
    expect(reelCaption(contentForTarget(content, { platform: 'instagram', textJson: JSON.stringify({ caption: 'Khusus IG' }) }) as never)).toBe('Khusus IG')
  })

  it('parse dan simpan', () => {
    expect(parseTargetText('rusak')).toEqual({})
    expect(targetTextJson({ title: '', caption: '' })).toBeNull()
    expect(targetTextJson({ caption: 'A' })).toBe('{"caption":"A"}')
  })
})
