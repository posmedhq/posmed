// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Content and target data shapes from the dashboard API.
export interface TargetView {
  id: string
  contentId: string
  platform: Platform
  format: string
  channel: { id: string, displayName: string, handle: string | null, avatarUrl: string | null } | null
  scheduledAt: number
  status: TargetStatus
  attempts: number
  lastErrorCode: string | null
  lastError: string | null
  platformPostUrl: string | null
  publishedAt: number | null
  // Problems that don't cancel the publish, for example a rejected YouTube cover.
  warningCode: string | null
  warning: string | null
  // TikTok inbox: deadline for marking it as posted before it expires.
  expiresAt: number | null
  // Custom text for this account. Empty means follow the platform text or the main text.
  text: { title?: string, caption?: string }
  // Views, likes, comments read from the platform, and when. YouTube only for now.
  stats?: { views: number, likes: number, comments: number } | null
  statsAt?: number | null
}

export interface ContentView {
  id: string
  title: string | null
  text: string | null
  hashtags: string | null
  platformText: Partial<Record<Platform, { title?: string, caption?: string }>>
  // Set while the brand is paused. Its scheduled targets are held, see isHeld().
  brand: { id: string, name: string, logoUrl: string | null, timezone: string, pausedAt: number | null } | null
  durationSec: number | null
  videoBytes: number | null
  source: 'manual' | 'api'
  kind: 'video' | 'photo' | 'carousel' | 'story'
  photoCount: number
  thumbUrl: string | null
  hasVideo: boolean
  mediaDeletedAt: number | null
  createdAt: number
  targets: TargetView[]
}

// Image for the post list. Permanent thumbnail or cover from storage first. Otherwise the public YouTube thumbnail of
// the published post (a fallback for posts without a cover).
export function contentThumb(c: Pick<ContentView, 'thumbUrl' | 'targets'>): string | null {
  if (c.thumbUrl) return c.thumbUrl
  for (const t of c.targets) {
    const id = t.platform === 'youtube' ? t.platformPostUrl?.match(/(?:shorts\/|v=|youtu\.be\/)([\w-]{6,})/)?.[1] : null
    if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  }
  return null
}

export interface ScheduleItem extends TargetView {
  title: string | null
  brand: { id: string, name: string, logoUrl: string | null, timezone: string, pausedAt: number | null } | null
}

// A scheduled target of a paused brand isn't sent until the brand resumes, so it shows as held, not scheduled.
export const isHeld = (status: string, brand: { pausedAt: number | null } | null | undefined) => status === 'scheduled' && !!brand?.pausedAt

// Date and time in the brand time zone, for display and form fields.
export function zonedParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

export function todayInZone(timeZone: string): string {
  return zonedParts(Date.now(), timeZone).date
}

// Default publish date in the form: today if every default time is still ahead (at least 5 minutes out), otherwise
// tomorrow. That way a default time that already passed can't make a video publish immediately without anyone
// noticing.
export function defaultPublishDate(timeZone: string, times: string[], now = Date.now()): string {
  const today = zonedParts(now, timeZone).date
  if (times.every(time => zonedToMs(today, time, timeZone) > now + 5 * 60_000)) return today
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

// Suggested time for "satu jam untuk semua": now + 30 minutes in the brand time zone, rounded up to 5 minutes, so the
// picked time stays close to now.
export function soonTime(timeZone: string, now = Date.now()): string {
  const step = 5 * 60_000
  return zonedParts(Math.ceil((now + 30 * 60_000) / step) * step, timeZone).time
}

// Inverse of zonedParts: date and time in the brand time zone to UTC milliseconds.
export function zonedToMs(date: string, time: string, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const [h, min] = time.split(':').map(Number) as [number, number]
  const guess = Date.UTC(y, m - 1, d, h, min)
  const offset = (utc: number) => {
    const p = zonedParts(utc, timeZone)
    const [py, pm, pd] = p.date.split('-').map(Number) as [number, number, number]
    const [ph, pmin] = p.time.split(':').map(Number) as [number, number]
    return Date.UTC(py, pm - 1, pd, ph, pmin) - Math.floor(utc / 60_000) * 60_000
  }
  return guess - offset(guess - offset(guess))
}

export function formatWhen(ms: number, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms))
}

// Display name for a video: the title, or the first caption line when there's no title (title is only required for
// YouTube).
export function contentName(c: { title: string | null, text: string | null }): string | null {
  const raw = c.title || c.text
  if (!raw) return null
  const line = raw.split('\n')[0]!.trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line || null
}
