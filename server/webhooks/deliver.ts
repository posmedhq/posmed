// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm'
import { brands, channels, contents, notifications, targets, webhookDeliveries, webhooks, WEBHOOK_EVENTS } from '../db/schema'
import type { Db } from '../db/types'
import { ulid } from '../utils/ids'
import { decryptSecret } from '../utils/secrets'
import { isPrivateHost } from '../utils/private-host'

// Outgoing webhooks. Called from the per-minute tick: new notifications (published, failed, waiting for a manual
// TikTok post) become one delivery per webhook, then due deliveries are sent. Notification deliveries are unique per
// webhook, so overlapping ticks can't create duplicates. Failures are retried 3 times (1 minute, 10 minutes, 1 hour).

export type WebhookEvent = typeof WEBHOOK_EVENTS[number]
export const RETRY_DELAYS_MS = [60_000, 10 * 60_000, 60 * 60_000]
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1
const TIMEOUT_MS = 10_000
// Notifications older than this aren't sent anymore, for example when a webhook was just re-enabled.
const MAX_AGE_MS = 24 * 60 * 60_000
const PER_TICK = 25

const EVENT_OF: Record<string, WebhookEvent> = { published: 'target.published', failed: 'target.failed', awaiting_manual: 'target.awaiting_manual' }

export type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'status'>>

export function parseEvents(json: string | null): WebhookEvent[] {
  try {
    const list = JSON.parse(json ?? '[]')
    return Array.isArray(list) ? list.filter((e): e is WebhookEvent => (WEBHOOK_EVENTS as readonly string[]).includes(e)) : []
  }
  catch {
    return []
  }
}

// Receiver URL: https, and not a local network address, so webhooks can't be used to hit the server's internal
// services. POSMED_WEBHOOK_ALLOW_PRIVATE=1 allows http and local addresses, for testing or CE on a private
// network. Hostnames that resolve to a local IP through DNS aren't checked here.
export function webhookUrlProblem(value: string, allowPrivate = false): string | null {
  let url: URL
  try {
    url = new URL(value)
  }
  catch {
    return 'invalid_url'
  }
  if (url.username || url.password) return 'invalid_url'
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:')) return 'https_required'
  if (!allowPrivate && isPrivateHost(url.hostname)) return 'private_address'
  return null
}

// X-Posmed-Signature: t=<unix seconds>,v1=<hex HMAC SHA-256 of "<t>.<body>">. The timestamp is signed too,
// so receivers can reject old deliveries that get replayed.
export async function signPayload(secret: string, body: string, timestamp: number) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${body}`)))
  return `t=${timestamp},v1=${[...mac].map(b => b.toString(16).padStart(2, '0')).join('')}`
}

export function generateWebhookSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return `whsec_${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}`
}

const iso = (ms: number | null | undefined) => (typeof ms === 'number' ? new Date(ms).toISOString() : null)

export function buildPayload(id: string, event: string, createdAt: number, data: Record<string, unknown>) {
  return { version: 1, id, event, created_at: iso(createdAt), data }
}

// Each new notification becomes a delivery for every active webhook subscribed to its event.
export async function queueWebhookDeliveries(db: Db, now = Date.now()) {
  const hooks = await db.select().from(webhooks).where(eq(webhooks.status, 'active'))
  let queued = 0
  for (const hook of hooks) {
    const events = parseEvents(hook.eventsJson)
    const sources = Object.entries(EVENT_OF).filter(([, e]) => events.includes(e)).map(([n]) => n) as (keyof typeof EVENT_OF)[]
    if (!sources.length) continue
    const rows = await db.select({ n: notifications, target: targets, content: contents, channel: channels, brandSlug: brands.slug, delivered: webhookDeliveries.id })
      .from(notifications)
      .leftJoin(webhookDeliveries, and(eq(webhookDeliveries.notificationId, notifications.id), eq(webhookDeliveries.webhookId, hook.id)))
      .leftJoin(targets, eq(targets.id, notifications.targetId))
      .leftJoin(contents, eq(contents.id, notifications.contentId))
      .leftJoin(channels, eq(channels.id, targets.channelId))
      .leftJoin(brands, eq(brands.id, notifications.brandId))
      .where(and(
        eq(notifications.workspaceId, hook.workspaceId),
        inArray(notifications.event, sources as never),
        gte(notifications.createdAt, Math.max(hook.createdAt, now - MAX_AGE_MS)),
        lte(notifications.createdAt, now),
        isNull(webhookDeliveries.id),
      ))
      .orderBy(asc(notifications.createdAt)).limit(PER_TICK)
    for (const r of rows) {
      const info = JSON.parse(r.n.dataJson) as Record<string, unknown>
      // TikTok inbox reminders aren't resent to webhooks, the first notice is enough.
      if (r.n.event === 'awaiting_manual' && Number(info.reminder ?? 0) > 0) continue
      const id = ulid(now)
      const event = EVENT_OF[r.n.event]!
      const payload = buildPayload(id, event, r.n.createdAt, {
        target_id: r.n.targetId,
        content_id: r.n.contentId,
        channel_id: r.target?.channelId ?? null,
        brand: r.brandSlug ?? null,
        title: info.title ?? r.content?.title ?? null,
        platform: r.target?.platform ?? info.platform ?? null,
        format: r.target?.format ?? null,
        account: r.channel ? (r.channel.handle ?? r.channel.displayName) : (info.channel ?? null),
        status: event.slice('target.'.length),
        scheduled_at: iso(r.target?.scheduledAt),
        published_at: iso(r.target?.publishedAt),
        external_post_id: r.target?.platformPostId ?? null,
        post_url: r.target?.platformPostUrl ?? info.url ?? null,
        error_code: r.n.event === 'failed' ? (info.errorCode ?? r.target?.lastErrorCode ?? null) : null,
        error: r.n.event === 'failed' ? (info.error ?? r.target?.lastError ?? null) : null,
        expires_at: r.n.event === 'awaiting_manual' ? iso(info.expiresAt as number | undefined) : null,
      })
      const inserted = await db.insert(webhookDeliveries).values({
        id, webhookId: hook.id, workspaceId: hook.workspaceId, notificationId: r.n.id, event,
        payloadJson: JSON.stringify(payload), nextAttemptAt: now, createdAt: now,
      }).onConflictDoNothing().returning({ id: webhookDeliveries.id })
      queued += inserted.length
    }
  }
  return queued
}

export interface SendOptions { encryptionKey: string, fetchImpl?: FetchLike, now?: number, allowPrivate?: boolean }

// Sends one delivery now. Used by scheduled delivery and the "Kirim uji" button.
export async function sendDelivery(db: Db, delivery: typeof webhookDeliveries.$inferSelect, hook: typeof webhooks.$inferSelect, opts: SendOptions) {
  const now = opts.now ?? Date.now()
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((url, init) => fetch(url, init))
  const attempt = delivery.attempts + 1
  let status: number | null = null
  let error: string | null = webhookUrlProblem(hook.url, opts.allowPrivate)
  if (!error) {
    try {
      const secret = await decryptSecret(hook.secretEnc, opts.encryptionKey)
      const signature = await signPayload(secret, delivery.payloadJson, Math.floor(now / 1000))
      const res = await fetchImpl(hook.url, {
        method: 'POST',
        // Redirects aren't followed, so a delivery can't be diverted to another address.
        redirect: 'manual',
        headers: { 'content-type': 'application/json', 'user-agent': 'Posmed-Webhook/1', 'x-posmed-event': delivery.event, 'x-posmed-delivery': delivery.id, 'x-posmed-signature': signature },
        body: delivery.payloadJson,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      status = res.status
      if (status < 200 || status >= 300) error = `http_${status}`
    }
    catch (err) {
      error = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'connection_failed'
    }
  }
  const ok = !error
  const done = ok || attempt >= MAX_ATTEMPTS || error === 'invalid_url' || error === 'https_required' || error === 'private_address'
  await db.update(webhookDeliveries).set({
    status: ok ? 'sent' : done ? 'failed' : 'pending',
    attempts: attempt,
    nextAttemptAt: done ? now : now + RETRY_DELAYS_MS[attempt - 1]!,
    responseStatus: status,
    error,
    sentAt: ok ? now : null,
  }).where(eq(webhookDeliveries.id, delivery.id))
  await db.update(webhooks).set({ lastStatus: ok ? String(status) : error, lastSentAt: now }).where(eq(webhooks.id, hook.id))
  return { ok, done, status, error }
}

export async function sendWebhookDeliveries(db: Db, opts: SendOptions) {
  const now = opts.now ?? Date.now()
  const due = await db.select({ d: webhookDeliveries, hook: webhooks }).from(webhookDeliveries)
    .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
    .where(and(eq(webhookDeliveries.status, 'pending'), lte(webhookDeliveries.nextAttemptAt, now), eq(webhooks.status, 'active')))
    .orderBy(asc(webhookDeliveries.nextAttemptAt)).limit(PER_TICK)
  const result = { sent: 0, failed: 0, retry: 0 }
  for (const { d, hook } of due) {
    // Push the due time forward first, so an overlapping tick can't send the same delivery twice.
    const claimed = await db.update(webhookDeliveries).set({ nextAttemptAt: now + 2 * TIMEOUT_MS })
      .where(and(eq(webhookDeliveries.id, d.id), eq(webhookDeliveries.attempts, d.attempts), eq(webhookDeliveries.status, 'pending'), lte(webhookDeliveries.nextAttemptAt, now)))
      .returning({ id: webhookDeliveries.id })
    if (!claimed.length) continue
    const res = await sendDelivery(db, d, hook, { ...opts, now })
    if (res.ok) result.sent++
    else if (res.done) result.failed++
    else result.retry++
  }
  return result
}

// Old deliveries are cleaned up, 30 days is enough for the history in settings.
export async function cleanupWebhookDeliveries(db: Db, now = Date.now()) {
  await db.delete(webhookDeliveries).where(lte(webhookDeliveries.createdAt, now - 30 * 86_400_000))
}
