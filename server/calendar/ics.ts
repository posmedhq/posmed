// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Builds an iCalendar (RFC 5545) file for the schedule feed. One event per target with the status in the title, so
// the schedule shows up in Google Calendar or a phone calendar. One-way feed, edits made in the calendar aren't
// read back.

export interface CalendarEvent {
  uid: string
  start: number
  durationMin: number
  title: string
  description: string
  url: string | null
  // Cancelled events are marked CANCELLED so they disappear from calendars that already stored them.
  cancelled: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')
export const icsTime = (ms: number) => {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}

// Property value text: backslash, semicolon, comma and newline get escaped.
export const icsText = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')

// Lines over 75 bytes are folded with CRLF plus one space, without splitting a UTF-8 character.
export function foldLine(line: string) {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    const limit = parts.length ? 74 : 75
    if (size + n > limit) {
      parts.push(current)
      current = ''
      size = 0
    }
    current += ch
    size += n
  }
  parts.push(current)
  return parts.join('\r\n ')
}

export function buildCalendar(opts: { name: string, now: number, events: CalendarEvent[] }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Posmed//Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(opts.name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]
  for (const e of opts.events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${icsTime(opts.now)}`,
      `DTSTART:${icsTime(e.start)}`,
      `DTEND:${icsTime(e.start + e.durationMin * 60_000)}`,
      `SUMMARY:${icsText(e.title)}`,
      `DESCRIPTION:${icsText(e.description)}`,
      // Line breaks in a URL would start a new property, so they're dropped.
      ...(e.url ? [`URL:${e.url.replace(/[\r\n]/g, '')}`] : []),
      `STATUS:${e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}

const PLATFORM: Record<string, string> = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', threads: 'Threads' }
const STATUS: Record<'id' | 'en', Record<string, string>> = {
  id: { draft: 'Draft', scheduled: 'Terjadwal', blocked_unverified: 'Tertahan', publishing: 'Dikirim', published: 'Tayang', failed: 'Gagal', awaiting_manual: 'Selesaikan di TikTok', expired: 'Kedaluwarsa', cancelled: 'Dibatalkan' },
  en: { draft: 'Draft', scheduled: 'Scheduled', blocked_unverified: 'On hold', publishing: 'Sending', published: 'Published', failed: 'Failed', awaiting_manual: 'Finish in TikTok', expired: 'Expired', cancelled: 'Cancelled' },
}
const LABEL = {
  id: { brand: 'Brand', status: 'Status', post: 'Postingan', open: 'Buka di Posmed', error: 'Kesalahan', untitled: 'Tanpa judul' },
  en: { brand: 'Brand', status: 'Status', post: 'Post', open: 'Open in Posmed', error: 'Error', untitled: 'Untitled' },
}

export interface FeedTarget {
  id: string
  contentId: string
  platform: string
  status: string
  scheduledAt: number
  title: string | null
  channel: { handle: string | null, displayName: string } | null
  brand: { name: string } | null
  platformPostUrl: string | null
  lastError: string | null
  publishedAt: number | null
}

// Event for one target. The title starts with the status so it reads at a glance in month view.
export function targetEvent(t: FeedTarget, opts: { locale: 'id' | 'en', origin: string | null, host: string }): CalendarEvent {
  const status = STATUS[opts.locale][t.status] ?? t.status
  const label = LABEL[opts.locale]
  const account = t.channel ? (t.channel.handle ? `@${t.channel.handle.replace(/^@/, '')}` : t.channel.displayName) : ''
  const open = opts.origin ? `${opts.origin}/video/${t.contentId}` : null
  const description = [
    t.brand ? `${label.brand}: ${t.brand.name}` : null,
    `${label.status}: ${status}`,
    t.status === 'failed' && t.lastError ? `${label.error}: ${t.lastError}` : null,
    t.platformPostUrl ? `${label.post}: ${t.platformPostUrl}` : null,
    open ? `${label.open}: ${open}` : null,
  ].filter(Boolean).join('\n')
  return {
    uid: `${t.id}@${opts.host}`,
    start: t.status === 'published' && t.publishedAt ? t.publishedAt : t.scheduledAt,
    durationMin: 15,
    title: `[${status}] ${t.title || label.untitled} · ${PLATFORM[t.platform] ?? t.platform}${account ? ` ${account}` : ''}`,
    description,
    url: t.platformPostUrl ?? open,
    cancelled: t.status === 'cancelled',
  }
}
