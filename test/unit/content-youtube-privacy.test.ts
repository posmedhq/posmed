// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { platformJsonOf, validateTexts } from '../../server/publishing/contents'

describe('visibilitas YouTube di konten', () => {
  const texts = (privacy: unknown) => {
    const fields: Record<string, string> = {}
    return { ...validateTexts({ title: 'Judul', text: 'Teks', youtube: { privacy } }, fields), fields }
  }

  it('tidak publik dan pribadi disimpan, publik tidak perlu disimpan', () => {
    expect(texts('unlisted').youtube).toEqual({ privacy: 'unlisted' })
    expect(texts('private').youtube).toEqual({ privacy: 'private' })
    expect(texts('public').youtube).toEqual({})
    expect(texts(null).youtube).toEqual({})
  })

  it('nilai asing ditolak', () => {
    expect(texts('rahasia').fields['youtube.privacy']).toBe('invalid')
  })

  it('disimpan di platform_json bersama judul khusus YouTube', () => {
    expect(JSON.parse(platformJsonOf({ youtube: { title: 'Khusus' } }, {}, { privacy: 'unlisted' })!)).toEqual({ youtube: { title: 'Khusus', privacy: 'unlisted' } })
    expect(platformJsonOf({}, {}, {})).toBeNull()
  })
})
