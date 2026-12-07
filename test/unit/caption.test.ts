// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { composeCaption, topHashtags } from '../../server/publishing/caption'

describe('composeCaption', () => {
  it('menambahkan hashtag di bawah teks', () => {
    expect(composeCaption('Kenapa es batu bening?', '#ohkokbisa #faktasains')).toBe('Kenapa es batu bening?\n\n#ohkokbisa #faktasains')
  })

  it('hashtag yang sudah ada di teks tidak dobel, tanpa membedakan huruf besar kecil', () => {
    const text = 'Kenapa es batu bening? #OhKokBisa'
    expect(composeCaption(text, '#ohkokbisa #faktasains #shorts')).toBe(`${text}\n\n#faktasains #shorts`)
    expect(composeCaption(text, '#ohkokbisa')).toBe(text)
  })

  it('kolom hashtag tanpa # atau dipisah koma tetap terkirim, duplikat di kolom sendiri dibuang', () => {
    expect(composeCaption('Teks', 'faktasains, #shorts shorts')).toBe('Teks\n\n#faktasains #shorts')
  })

  it('teks atau hashtag kosong', () => {
    expect(composeCaption(null, '#ohkokbisa')).toBe('#ohkokbisa')
    expect(composeCaption('Teks saja', null)).toBe('Teks saja')
    expect(composeCaption('  ', '  ')).toBe('')
  })
})

describe('topHashtags', () => {
  it('urut dari yang paling sering, lalu yang paling baru, tanpa membedakan huruf besar kecil', () => {
    const texts = ['Baru #OhKokBisa #shorts', 'Lama #ohkokbisa #faktasains', 'Lebih lama #faktasains #ohkokbisa #es']
    expect(topHashtags(texts)).toEqual(['#OhKokBisa', '#faktasains', '#shorts', '#es'])
    expect(topHashtags(texts, 2)).toEqual(['#OhKokBisa', '#faktasains'])
    expect(topHashtags([null, ''])).toEqual([])
  })
})
