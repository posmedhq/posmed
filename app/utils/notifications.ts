// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Notification display for the bell and the Notifikasi page. Text is built from the type and data, not stored on the
// server.
export type NotificationKind = 'published' | 'failed' | 'awaiting_manual' | 'reauth_required' | 'ingested' | 'storage_full'

export interface NotificationItem {
  id: string
  event: NotificationKind
  brandId: string | null
  contentId: string | null
  targetId: string | null
  data: {
    title?: string | null
    brand?: string | null
    channel?: string | null
    platform?: Platform
    url?: string | null
    errorCode?: string | null
    error?: string | null
    targets?: number
    caption?: string | null
    reminder?: number
    expiresAt?: number
    deadline?: number
    usedMb?: number
    limitMb?: number
    pct?: number
  }
  telegramStatus: 'pending' | 'sent' | 'skipped' | 'failed'
  read: boolean
  createdAt: number
}

export const NOTIFICATION_EVENTS: NotificationKind[] = ['published', 'failed', 'awaiting_manual', 'reauth_required', 'ingested', 'storage_full']

// Icons for events with no platform, colored by the event's tone.
export const NOTIFICATION_META: Record<NotificationKind, { icon: string, tone: 'ok' | 'bad' | 'warn' | 'accent' }> = {
  published: { icon: 'lucide:circle-check', tone: 'ok' },
  failed: { icon: 'lucide:circle-x', tone: 'bad' },
  awaiting_manual: { icon: 'lucide:inbox', tone: 'warn' },
  reauth_required: { icon: 'lucide:link-2-off', tone: 'bad' },
  ingested: { icon: 'lucide:download', tone: 'accent' },
  storage_full: { icon: 'lucide:hard-drive', tone: 'warn' },
}

export function notificationLink(n: NotificationItem): string {
  if (n.event === 'reauth_required') return '/accounts'
  if (n.event === 'storage_full') return '/settings/storage'
  return n.contentId ? `/video/${n.contentId}` : '/notifications'
}

// Compact time in the browser's time zone: the time for today, "Kemarin", then the date.
export function notificationTime(ms: number, locale: string, yesterday: string, now = Date.now()): string {
  const day = (x: number) => new Date(x).toDateString()
  if (day(ms) === day(now)) return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)
  if (day(ms) === day(now - 86_400_000)) return yesterday
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(ms)
}
