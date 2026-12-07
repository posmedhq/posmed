// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { isHeld, todayInZone, zonedParts } from './contents'
import type { ScheduleItem } from './contents'

// Shared calendar card logic for Jadwal and Beranda: dates as YYYY-MM-DD, cards per target or per post per day, and
// video stock (upcoming days that already have something scheduled).

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function mondayOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return addDays(date, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7))
}

// Selectable publish dates: today through the plan limit (useAuth().horizonDays), same as the server.
export function scheduleDateRange(timeZone: string, horizonDays: number): { min: string, max: string } {
  const min = todayInZone(timeZone)
  return { min, max: addDays(min, horizonDays) }
}

export interface ScheduleCard {
  key: string
  contentId: string
  title: string
  items: ScheduleItem[]
  tone: 'ok' | 'warn' | 'bad' | ''
  movable: boolean
  at: number
}

const EDITABLE = ['draft', 'scheduled', 'blocked_unverified']

export function cardTone(items: ScheduleItem[]): ScheduleCard['tone'] {
  if (items.some(i => i.status === 'failed' || i.status === 'expired')) return 'bad'
  if (items.some(i => i.status === 'awaiting_manual' || isHeld(i.status, i.brand))) return 'warn'
  if (items.every(i => i.status === 'published')) return 'ok'
  return ''
}

// Cards per day in the team time zone. When grouped, one content's targets on the same day become a single card.
export function cardsByDay(items: ScheduleItem[], timeZone: string, grouped: boolean, untitled: string): Record<string, ScheduleCard[]> {
  const map: Record<string, ScheduleCard[]> = {}
  for (const item of items) {
    const day = zonedParts(item.scheduledAt, timeZone).date
    const list = (map[day] ??= [])
    const key = grouped ? item.contentId : item.id
    const existing = list.find(c => c.key === key)
    if (existing) existing.items.push(item)
    else list.push({ key, contentId: item.contentId, title: item.title || untitled, items: [item], tone: '', movable: false, at: item.scheduledAt })
  }
  for (const list of Object.values(map)) {
    for (const c of list) {
      c.tone = cardTone(c.items)
      c.movable = c.items.every(i => EDITABLE.includes(i.status))
    }
    list.sort((a, b) => a.at - b.at)
  }
  return map
}

// A day counts as filled if a target will publish or already has. Drafts, failures, and cancellations don't count.
const FILLS = ['scheduled', 'publishing', 'published', 'awaiting_manual', 'blocked_unverified']

export interface Stock {
  cells: { date: string, filled: boolean }[]
  // Number of consecutive filled days starting today.
  days: number
  // First empty day, null if every day in the range is filled.
  emptyFrom: string | null
}

export function videoStock(items: ScheduleItem[], today: string, timeZone: string, span = 14): Stock {
  const filled = new Set(items.filter(i => FILLS.includes(i.status)).map(i => zonedParts(i.scheduledAt, timeZone).date))
  const cells = Array.from({ length: span }, (_, i) => {
    const date = addDays(today, i)
    return { date, filled: filled.has(date) }
  })
  const first = cells.findIndex(c => !c.filled)
  return { cells, days: first === -1 ? span : first, emptyFrom: first === -1 ? null : cells[first]!.date }
}
