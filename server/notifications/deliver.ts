// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, eq, inArray, lt, lte, sql } from 'drizzle-orm'
import { contents, notifications, users, workspaceIntegrations, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { decryptSecret } from '../utils/secrets'
import { insertLog, type NotificationData } from './record'
import { fitsPhotoCaption, parseTelegramConfig, telegramCall, telegramText, TelegramError, type FetchLike } from './telegram'

// Sends pending notifications to Telegram, called from the per-minute tick after runPublishing.
// Each notification is claimed with a conditional bump of telegram_attempts, so two overlapping ticks
// never send the same message twice.

export const TELEGRAM_MAX_ATTEMPTS = 3
// Notifications stuck for more than a day aren't sent anymore, the news is stale by then.
export const TELEGRAM_MAX_AGE_MS = 24 * 60 * 60_000
const PER_TICK = 20

export interface DeliverOptions {
  now?: number
  encryptionKey: string
  // Dashboard origin for links in messages. null when unknown (for example Docker without POSMED_PUBLIC_URL).
  origin: string | null
  fetchImpl?: FetchLike
  // Reads the video cover from workspace storage. If there is one, a video notification goes out as a photo with
  // the message as its caption. Without it (or if the cover can't be read) the message is sent as text.
  cover?: (workspaceId: string, path: string) => Promise<Blob | null>
}

export interface DeliverResult { sent: number, skipped: number, failed: number, expired: number }

export async function deliverNotifications(db: Db, opts: DeliverOptions): Promise<DeliverResult> {
  const now = opts.now ?? Date.now()
  const result: DeliverResult = { sent: 0, skipped: 0, failed: 0, expired: 0 }

  const expired = await db.update(notifications).set({ telegramStatus: 'failed', telegramError: 'expired' })
    .where(and(eq(notifications.telegramStatus, 'pending'), lt(notifications.createdAt, now - TELEGRAM_MAX_AGE_MS)))
    .returning({ id: notifications.id })
  result.expired = expired.length

  // Future-dated notifications (YouTube publishAt) are sent when the publish time arrives.
  const pending = await db.select().from(notifications).where(and(eq(notifications.telegramStatus, 'pending'), lte(notifications.createdAt, now)))
    .orderBy(asc(notifications.createdAt)).limit(PER_TICK)
  if (!pending.length) return result

  const workspaceIds = [...new Set(pending.map(n => n.workspaceId))]
  const integrations = await db.select().from(workspaceIntegrations)
    .where(and(inArray(workspaceIntegrations.workspaceId, workspaceIds), eq(workspaceIntegrations.kind, 'telegram')))
  // Message language follows the workspace owner.
  const owners = await db.select({ id: workspaces.id, locale: users.locale, timeZone: workspaces.timezone }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId)).where(inArray(workspaces.id, workspaceIds))
  const tokens = new Map<string, string | null>()
  const contentIds = [...new Set(pending.map(n => n.contentId).filter((id): id is string => !!id))]
  const covers = new Map((opts.cover && contentIds.length
    ? await db.select({ id: contents.id, coverPath: contents.coverPath }).from(contents).where(inArray(contents.id, contentIds))
    : []).map(c => [c.id, c.coverPath]))

  for (const n of pending) {
    const row = integrations.find(i => i.workspaceId === n.workspaceId)
    const config = parseTelegramConfig(row?.configJson)
    if (!row?.secretEnc || !config.enabled || !config.chatId || !config.events[n.event]) {
      await db.update(notifications).set({ telegramStatus: 'skipped' }).where(and(eq(notifications.id, n.id), eq(notifications.telegramStatus, 'pending')))
      result.skipped++
      continue
    }
    const [claimed] = await db.update(notifications).set({ telegramAttempts: sql`${notifications.telegramAttempts} + 1` })
      .where(and(eq(notifications.id, n.id), eq(notifications.telegramStatus, 'pending'), eq(notifications.telegramAttempts, n.telegramAttempts)))
      .returning({ attempts: notifications.telegramAttempts })
    if (!claimed) continue

    if (!tokens.has(row.workspaceId)) tokens.set(row.workspaceId, await decryptSecret(row.secretEnc, opts.encryptionKey).catch(() => null))
    const token = tokens.get(row.workspaceId)
    const data = JSON.parse(n.dataJson) as NotificationData
    const locale = owners.find(o => o.id === n.workspaceId)?.locale === 'en' ? 'en' : 'id'
    const link = opts.origin && n.contentId ? `${opts.origin}/video/${n.contentId}` : null
    try {
      if (!token) throw new TelegramError('Token bot tidak bisa dibuka, simpan ulang di Pengaturan › Notifikasi.', 401)
      const text = telegramText(n.event, data, locale, link, now, owners.find(o => o.id === n.workspaceId)?.timeZone)
      const coverPath = n.contentId ? covers.get(n.contentId) : null
      const photo = coverPath && opts.cover && fitsPhotoCaption(text) ? await opts.cover(n.workspaceId, coverPath).catch(() => null) : null
      let sent = false
      if (photo) {
        const form = new FormData()
        form.set('chat_id', config.chatId)
        form.set('caption', text)
        form.set('parse_mode', 'HTML')
        form.set('photo', photo, coverPath!.split('/').pop() || 'cover.jpg')
        try {
          await telegramCall(token, 'sendPhoto', form, opts.fetchImpl)
          sent = true
        }
        catch (err) {
          // Telegram rejected the photo (format or size), send the message as text anyway.
          if (!(err instanceof TelegramError) || err.status !== 400) throw err
        }
      }
      if (!sent) await telegramCall(token, 'sendMessage', { chat_id: config.chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }, opts.fetchImpl)
      await batch(db, [
        db.update(notifications).set({ telegramStatus: 'sent', telegramError: null, sentTelegramAt: now }).where(eq(notifications.id, n.id)),
        insertLog(db, { workspaceId: n.workspaceId, source: 'notification', level: 'info', code: 'telegram_sent', data: { event: n.event, title: data.title ?? null }, refType: 'notification', refId: n.id, now }),
      ])
      result.sent++
    }
    catch (err) {
      const error = err instanceof TelegramError ? err : new TelegramError(err instanceof Error ? err.message.slice(0, 300) : 'unknown', 0)
      const final = error.permanent || claimed.attempts >= TELEGRAM_MAX_ATTEMPTS
      await batch(db, [
        db.update(notifications).set({ telegramError: error.message, ...(final ? { telegramStatus: 'failed' as const } : {}) }).where(eq(notifications.id, n.id)),
        insertLog(db, { workspaceId: n.workspaceId, source: 'notification', level: final ? 'error' : 'warn', code: final ? 'telegram_failed' : 'telegram_retry', data: { event: n.event, error: error.message, attempt: claimed.attempts }, refType: 'notification', refId: n.id, now }),
        // Permanent errors show up in Pengaturan › Notifikasi so the user knows what to fix.
        ...(error.permanent ? [db.update(workspaceIntegrations).set({ status: 'error' as const, lastError: error.message, updatedAt: now }).where(eq(workspaceIntegrations.id, row.id))] : []),
      ])
      if (final) result.failed++
    }
  }
  return result
}
