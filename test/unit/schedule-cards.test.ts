// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { addDays, cardsByDay, mondayOf, videoStock } from '../../app/utils/schedule'
import type { ScheduleItem } from '../../app/utils/contents'

const TZ = 'Asia/Jakarta'
// 10 Nov 2026 at 07.00 WIB.
const at = (date: string, time = '07:00') => Date.parse(`${date}T${time}:00+07:00`)
let n = 0
const item = (date: string, status: string, contentId = `c${++n}`, time = '07:00') =>
  ({ id: `t${++n}`, contentId, platform: 'youtube', status, scheduledAt: at(date, time), title: `Video ${contentId}` }) as unknown as ScheduleItem

describe('tanggal', () => {
  it('addDays dan mondayOf melewati batas bulan', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(mondayOf('2026-11-10')).toBe('2026-11-09')
    expect(mondayOf('2026-11-09')).toBe('2026-11-09')
    expect(mondayOf('2026-11-15')).toBe('2026-11-09')
  })
})

describe('cardsByDay', () => {
  it('dikelompokkan per postingan per hari, nada kartu dari status terburuk', () => {
    const list = [item('2026-11-10', 'published', 'a'), item('2026-11-10', 'failed', 'a', '12:00'), item('2026-11-10', 'scheduled', 'b', '09:00')]
    const days = cardsByDay(list, TZ, true, 'Tanpa judul')
    expect(days['2026-11-10']!.map(c => [c.contentId, c.items.length, c.tone, c.movable])).toEqual([['a', 2, 'bad', false], ['b', 1, '', true]])
    expect(cardsByDay(list, TZ, false, 'x')['2026-11-10']).toHaveLength(3)
  })

  it('jadwal dari brand yang dijeda diberi nada peringatan, setelah dilanjutkan kembali biasa', () => {
    const paused = { ...item('2026-11-12', 'scheduled', 'p'), brand: { id: 'b', name: 'Tiktoker', logoUrl: null, timezone: TZ, pausedAt: 1 } }
    const active = { ...paused, id: 'x', brand: { ...paused.brand, pausedAt: null } }
    expect(cardsByDay([paused], TZ, true, 'Tanpa judul')['2026-11-12']![0]!.tone).toBe('warn')
    expect(cardsByDay([active], TZ, true, 'Tanpa judul')['2026-11-12']![0]!.tone).toBe('')
  })

  it('hari mengikuti zona waktu tim, bukan UTC', () => {
    // 01.00 WIB on 11 Nov is still 10 Nov in UTC.
    const days = cardsByDay([item('2026-11-11', 'scheduled', 'a', '01:00')], TZ, true, 'x')
    expect(Object.keys(days)).toEqual(['2026-11-11'])
  })
})

describe('videoStock', () => {
  it('menghitung hari berturut-turut yang terisi dari hari ini', () => {
    const list = [
      item('2026-11-10', 'published'),
      item('2026-11-11', 'scheduled'),
      item('2026-11-12', 'awaiting_manual'),
      // Drafts and failed targets don't fill a day.
      item('2026-11-13', 'draft'),
      item('2026-11-13', 'failed'),
      item('2026-11-14', 'scheduled'),
    ]
    const s = videoStock(list, '2026-11-10', TZ, 7)
    expect(s.days).toBe(3)
    expect(s.emptyFrom).toBe('2026-11-13')
    expect(s.cells.map(c => c.filled)).toEqual([true, true, true, false, true, false, false])
  })

  it('semua terisi dan semua kosong', () => {
    const full = Array.from({ length: 3 }, (_, i) => item(addDays('2026-11-10', i), 'scheduled'))
    expect(videoStock(full, '2026-11-10', TZ, 3)).toMatchObject({ days: 3, emptyFrom: null })
    expect(videoStock([], '2026-11-10', TZ, 3)).toMatchObject({ days: 0, emptyFrom: '2026-11-10' })
  })
})
