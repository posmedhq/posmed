// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Converts a local date and time in the brand's time zone to UTC milliseconds, no extra library.
// Times are stored as UTC and displayed in the brand's time zone.

function offsetAt(utc: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utc))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(utc / 1000) * 1000
}

// date YYYY-MM-DD and time HH:MM in timeZone, returns UTC milliseconds.
export function zonedToUtc(date: string, time: string, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const [h, min] = time.split(':').map(Number) as [number, number]
  const guess = Date.UTC(y, m - 1, d, h, min)
  // Computed twice so it's correct around daylight saving changes.
  const first = guess - offsetAt(guess, timeZone)
  return guess - offsetAt(first, timeZone)
}

// Today's date (YYYY-MM-DD) in a given time zone.
export function todayIn(timeZone: string, now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
}

// How far ahead scheduling is allowed, in days. Taken from schedule_horizon_days in plan_limits (the cloud layer
// sets it per plan). Unlimited plans (CE) use this guard so a mistyped year doesn't slip through, override with
// POSMED_SCHEDULE_HORIZON_DAYS. The platforms don't limit it, since uploads start close to the publish time.
export const DEFAULT_SCHEDULE_HORIZON_DAYS = 365
const DAY_MS = 86_400_000
export const maxScheduleDate = (timeZone: string, horizonDays: number, now = Date.now()) => todayIn(timeZone, now + horizonDays * DAY_MS)
// Limit in milliseconds: end of the last day, plus a day of slack so time zone differences don't cause rejections.
export const maxScheduleAt = (horizonDays: number, now = Date.now()) => now + (horizonDays + 1) * DAY_MS

export function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : null
}

// Platforms that publish on their own at the scheduled time (YouTube publishAt) get uploaded early, so large
// videos or a busy queue still go live on time. Other platforms are sent right at the scheduled time.
export const PUBLISH_LEAD_MS: Partial<Record<'youtube' | 'instagram' | 'tiktok' | 'facebook' | 'threads', number>> = { youtube: 30 * 60_000, facebook: 30 * 60_000, instagram: 30 * 60_000 }

export function jobRunAt(platform: keyof typeof PUBLISH_LEAD_MS | string, scheduledAt: number, now: number): number {
  const lead = PUBLISH_LEAD_MS[platform as keyof typeof PUBLISH_LEAD_MS] ?? 0
  return Math.max(Math.min(now, scheduledAt), scheduledAt - lead)
}
