// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { NotificationData, NotificationEvent } from './record'

// Small Telegram Bot API client plus message text. The bot token only appears in the request URL, never in error
// messages.

export class TelegramError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }

  // Bot blocked, chat missing or wrong token: retrying won't help.
  get permanent() {
    return [400, 401, 403, 404].includes(this.status)
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

// FormData body for sending a file (sendPhoto), JSON otherwise.
export async function telegramCall<T>(token: string, method: string, body: Record<string, unknown> | FormData = {}, fetchImpl: FetchLike = fetch): Promise<T> {
  let res: Response
  const form = body instanceof FormData
  try {
    res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: form ? {} : { 'content-type': 'application/json' },
      body: form ? body : JSON.stringify(body),
      // Photo uploads take longer than text messages.
      signal: AbortSignal.timeout(form ? 30_000 : 10_000),
    })
  }
  catch (err) {
    // The network cause is logged for the server admin. The URL isn't logged because it contains the bot token.
    const cause = (err as { cause?: { code?: string, message?: string } }).cause
    const reason = cause?.code ?? cause?.message ?? (err as Error).name
    console.warn(`[posmed] Telegram ${method} gagal terhubung: ${reason}`)
    throw new TelegramError(`Tidak bisa menghubungi api.telegram.org (${reason}).`, 0)
  }
  const json = await res.json().catch(() => null) as { ok?: boolean, result?: T, description?: string, error_code?: number } | null
  if (!json?.ok) throw new TelegramError((json?.description ?? `HTTP ${res.status}`).slice(0, 300), json?.error_code ?? res.status)
  return json.result as T
}

// Telegram photo captions max out at 1024 characters after HTML tags are stripped. Longer messages (for example a
// TikTok caption included for the inbox) are sent as plain text without the photo.
export const TELEGRAM_CAPTION_MAX = 1024
export const fitsPhotoCaption = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt);/g, '&').length <= TELEGRAM_CAPTION_MAX

export const validBotToken = (token: string) => /^\d{5,15}:[\w-]{30,60}$/.test(token)
export const validChatId = (id: string) => /^(-?\d{1,20}|@[a-zA-Z][\w]{3,31})$/.test(id)

export const TELEGRAM_EVENTS: NotificationEvent[] = ['published', 'failed', 'awaiting_manual', 'reauth_required', 'ingested', 'storage_full']
// Videos coming in through the API aren't sent to Telegram unless enabled, since there can be a lot of them per day.
export const DEFAULT_TELEGRAM_EVENTS: Record<NotificationEvent, boolean> = { published: true, failed: true, awaiting_manual: true, reauth_required: true, ingested: false, storage_full: true }

export interface TelegramConfig {
  enabled: boolean
  chatId: string | null
  botUsername: string | null
  events: Record<NotificationEvent, boolean>
}

export function parseTelegramConfig(json: string | null | undefined): TelegramConfig {
  const raw = (() => {
    try {
      return json ? JSON.parse(json) as Partial<TelegramConfig> : {}
    }
    catch {
      return {}
    }
  })()
  return {
    enabled: raw.enabled === true,
    chatId: typeof raw.chatId === 'string' ? raw.chatId : null,
    botUsername: typeof raw.botUsername === 'string' ? raw.botUsername : null,
    events: { ...DEFAULT_TELEGRAM_EVENTS, ...(raw.events ?? {}) },
  }
}

type Locale = 'id' | 'en'
const PLATFORM_NAMES = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads', tiktok: 'TikTok' } as const

const TEXT = {
  id: {
    published: '✅ <b>Terbit</b>',
    failed: '❌ <b>Gagal terbit</b>',
    awaiting_manual: '📥 <b>Siap di inbox, tinggal tap Post</b>',
    reauth_required: '⚠️ <b>Akun perlu dihubungkan ulang</b>',
    reauthSoon: (when: string) => `⏳ <b>Hubungkan ulang akun sebelum ${when}</b>`,
    reauthTargets: (n: number) => `${n} jadwal setelah tanggal itu akan gagal kalau akun belum dihubungkan ulang.`,
    reauthHow: 'Buka Akun sosmed di Posmed, lalu Hubungkan ulang.',
    ingested: '📩 <b>Video masuk lewat API</b>',
    storage_full: '💾 <b>Penyimpanan hampir penuh</b>',
    storageFull: '💾 <b>Penyimpanan penuh</b>',
    storageUsed: (used: number, limit: number) => `${used} dari ${limit} MB terpakai. Hapus file postingan yang sudah tayang di Pengaturan → Penyimpanan, atau naikkan paket.`,
    reminder: '⏰ <b>Pengingat: video masih di inbox</b>',
    inboxHint: (hours: number) => `Buka TikTok di HP, tempel caption di bawah, lalu tap Post. Tandai sudah diposting di Posmed dalam ${hours} jam.`,
    captionLabel: 'Caption (tap untuk salin):',
    untitled: '(tanpa judul)',
    targets: (n: number) => `${n} jadwal dibuat`,
    open: 'Buka di Posmed',
    test: '✅ <b>Posmed terhubung</b>\nNotifikasi postingan akan dikirim ke chat ini.',
  },
  en: {
    published: '✅ <b>Published</b>',
    failed: '❌ <b>Publish failed</b>',
    awaiting_manual: '📥 <b>Ready in inbox, tap Post</b>',
    reauth_required: '⚠️ <b>Account needs reconnecting</b>',
    reauthSoon: (when: string) => `⏳ <b>Reconnect this account before ${when}</b>`,
    reauthTargets: (n: number) => `${n} ${n === 1 ? 'post' : 'posts'} after that date will fail unless the account is reconnected.`,
    reauthHow: 'Open Social accounts in Posmed, then Reconnect.',
    ingested: '📩 <b>Video received via API</b>',
    storage_full: '💾 <b>Storage almost full</b>',
    storageFull: '💾 <b>Storage full</b>',
    storageUsed: (used: number, limit: number) => `${used} of ${limit} MB used. Delete files of published posts in Settings → Storage, or upgrade your plan.`,
    reminder: '⏰ <b>Reminder: video still in inbox</b>',
    inboxHint: (hours: number) => `Open TikTok on your phone, paste the caption below, then tap Post. Mark it as posted in Posmed within ${hours} ${hours === 1 ? 'hour' : 'hours'}.`,
    captionLabel: 'Caption (tap to copy):',
    untitled: '(untitled)',
    targets: (n: number) => `${n} ${n === 1 ? 'target' : 'targets'} scheduled`,
    open: 'Open in Posmed',
    test: '✅ <b>Posmed connected</b>\nPost notifications will be sent to this chat.',
  },
} as const

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// HTML message for one notification. The link points to the content page in the dashboard when the origin is known.
export function telegramText(event: NotificationEvent, data: NotificationData, locale: Locale, link: string | null, now = Date.now(), timeZone = 'Asia/Jakarta'): string {
  const t = TEXT[locale]
  // Reminder before a token expires: deadline date, affected schedules, and how to fix it.
  if (event === 'reauth_required' && data.deadline && data.deadline > now) {
    const when = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(data.deadline))
    const lines = [data.platform ? `${t.reauthSoon(when)} · ${PLATFORM_NAMES[data.platform]}` : t.reauthSoon(when)]
    if (data.channel) lines.push(escapeHtml(String(data.channel)))
    if (data.targets) lines.push(t.reauthTargets(data.targets))
    lines.push(t.reauthHow)
    return lines.join('\n')
  }
  if (event === 'storage_full') {
    const lines: string[] = [data.pct && data.pct >= 100 ? t.storageFull : t.storage_full, t.storageUsed(data.usedMb ?? 0, data.limitMb ?? 0)]
    if (link) lines.push(`<a href="${escapeHtml(link)}">${t.open}</a>`)
    return lines.join('\n')
  }
  const label = event === 'awaiting_manual' && data.reminder ? t.reminder : t[event]
  const head = data.platform ? `${label} · ${PLATFORM_NAMES[data.platform]}` : label
  const lines = [head, `<b>${escapeHtml(data.title ?? t.untitled)}</b>`]
  const where = [data.brand, data.channel].filter(Boolean).map(s => escapeHtml(String(s))).join(' · ')
  if (where) lines.push(where)
  if (event === 'failed' && (data.error || data.errorCode)) lines.push(escapeHtml([data.error, data.errorCode && `(${data.errorCode})`].filter(Boolean).join(' ')))
  if (event === 'ingested' && data.targets !== undefined) lines.push(t.targets(data.targets))
  if (event === 'awaiting_manual') {
    if (data.expiresAt) lines.push(t.inboxHint(Math.max(1, Math.round((data.expiresAt - now) / 3_600_000))))
    if (data.caption) lines.push('', t.captionLabel, `<code>${escapeHtml(data.caption)}</code>`)
  }
  if (data.url) lines.push(escapeHtml(data.url))
  if (link) lines.push(`<a href="${escapeHtml(link)}">${t.open}</a>`)
  return lines.join('\n')
}

export const telegramTestText = (locale: Locale) => TEXT[locale].test
