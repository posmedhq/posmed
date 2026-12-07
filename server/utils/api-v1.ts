// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, or } from 'drizzle-orm'
import { brands, contents, targets } from '../db/schema'
import type { Db } from '../db/types'
import type { ContentView, TargetView } from '../publishing/views'
import type { BrandView } from './brands'

// Shared helpers for the public /api/v1 routes. Every route uses an API key (Authorization: Bearer pm_…),
// snake_case fields and ISO 8601 UTC times. A key limited to one brand only sees and changes that brand's data.
// Other brands' data gets a 404, same as data that really doesn't exist.

// Checks the key and counts the request against its rate limit. MCP passes rate: false for its own wrapper call,
// because every tool call it makes goes through a /api/v1 route that counts it there.
export async function requireApiKey(event: H3Event, opts: { rate?: boolean } = {}) {
  const db = getDb(event)
  const key = await apiKeyFromRequest(event)
  if (!key) {
    const bad = await consumeRateLimit(db, `api:badkey:${clientIp(event) ?? 'unknown'}`, API_BAD_KEY.limit, API_BAD_KEY.window)
    if (!bad.ok) throw tooManyRequests(event, bad.retryAfter)
    throw apiError(401, 'invalid_api_key')
  }
  if (opts.rate === false) return key

  const limits = apiRateLimits(event)
  const all = await consumeRateLimit(db, `api:key:${key.keyId}`, limits.perMinute, 60)
  setResponseHeader(event, 'X-RateLimit-Limit', limits.perMinute)
  setResponseHeader(event, 'X-RateLimit-Remaining', Math.max(0, limits.perMinute - all.count))
  if (!all.ok) throw tooManyRequests(event, all.retryAfter)
  if (isHeavyCall(event)) {
    const heavy = await consumeRateLimit(db, `api:upload:${key.keyId}`, limits.uploadsPerMinute, 60)
    if (!heavy.ok) throw tooManyRequests(event, heavy.retryAfter)
  }
  return key
}

// Uploads and ingest move or create files, so they get their own, lower limit.
function isHeavyCall(event: H3Event) {
  if (event.method === 'GET' || event.method === 'HEAD') return false
  const path = getRequestURL(event).pathname
  return path.startsWith('/api/v1/uploads') || path === '/api/v1/ingest'
}

function tooManyRequests(event: H3Event, retryAfter: number) {
  setResponseHeader(event, 'Retry-After', retryAfter)
  return apiError(429, 'rate_limited', { retry_after: retryAfter })
}

export type V1Key = Awaited<ReturnType<typeof requireApiKey>>

export const iso = (ms: number | null | undefined) => (typeof ms === 'number' ? new Date(ms).toISOString() : null)

// Time from the client, an ISO 8601 string (with time zone) or UTC milliseconds. null if invalid.
export function parseTime(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null
  if (typeof value !== 'string' || !value.trim()) return null
  if (/^\d+$/.test(value.trim())) return Number(value.trim())
  // Without a time zone the date is ambiguous, so it's rejected rather than silently read as UTC.
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

// Brand by slug or id, checked against the key's brand limit.
export async function brandForKey(db: Db, key: V1Key, ref: string) {
  const value = ref.trim()
  const [found] = await db.select().from(brands)
    .where(and(eq(brands.workspaceId, key.workspaceId), or(eq(brands.id, value), eq(brands.slug, value.toLowerCase())))).limit(1)
  if (!found) throw apiError(404, 'brand_not_found')
  if (key.brandId && key.brandId !== found.id) throw apiError(403, 'brand_not_allowed')
  return found
}

// Checks the target exists in the key's workspace and in a brand the key is allowed to use.
export async function assertTargetForKey(db: Db, key: V1Key, targetId: string) {
  const [row] = await db.select({ brandId: contents.brandId }).from(targets)
    .innerJoin(contents, eq(contents.id, targets.contentId))
    .where(and(eq(targets.id, targetId), eq(targets.workspaceId, key.workspaceId))).limit(1)
  if (!row || (key.brandId && row.brandId !== key.brandId)) throw apiError(404, 'not_found')
}

export function v1Brand(b: BrandView) {
  return {
    id: b.id,
    slug: b.slug,
    name: b.name,
    timezone: b.timezone,
    paused_at: iso(b.pausedAt),
    channels: b.channels.map(c => ({ id: c.id, platform: c.platform, handle: c.handle, name: c.displayName, default_time: c.defaultTime, status: c.status })),
  }
}

export function v1Target(t: TargetView) {
  return {
    id: t.id,
    content_id: t.contentId,
    platform: t.platform,
    format: t.format,
    channel: t.channel ? { id: t.channel.id, handle: t.channel.handle, name: t.channel.displayName } : null,
    scheduled_at: iso(t.scheduledAt),
    status: t.status,
    attempts: t.attempts,
    error_code: t.lastErrorCode,
    error: t.lastError,
    warning: t.warning,
    post_url: t.platformPostUrl,
    published_at: iso(t.publishedAt),
    expires_at: iso(t.expiresAt),
  }
}

export function v1Content(c: ContentView) {
  return {
    id: c.id,
    kind: c.kind,
    title: c.title,
    text: c.text,
    hashtags: c.hashtags,
    brand: c.brand ? { id: c.brand.id, name: c.brand.name } : null,
    source: c.source,
    duration_sec: c.durationSec,
    photo_count: c.photoCount,
    media_deleted_at: iso(c.mediaDeletedAt),
    created_at: iso(c.createdAt),
    targets: c.targets.map(v1Target),
  }
}

const snake = (k: string) => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)

// Deeply renames camelCase fields to snake_case. The contents of `headers` are left alone, since those are HTTP
// header names that must be sent as is.
export function snakeKeys<T>(value: T): unknown {
  if (Array.isArray(value)) return value.map(v => snakeKeys(v))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [snake(k), k === 'headers' ? v : snakeKeys(v)]))
}

// Runs a function shared with the dashboard and renames fields in invalid_input errors to snake_case.
export async function snakeFields<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  }
  catch (err) {
    const data = (err as { data?: { fields?: Record<string, string> } }).data
    if (data?.fields) data.fields = Object.fromEntries(Object.entries(data.fields).map(([k, v]) => [snake(k), v]))
    throw err
  }
}

// Video upload for the public API: snake_case, ISO times.
export function v1Upload(u: { createdAt: number } & Record<string, unknown>) {
  const out = snakeKeys(u) as Record<string, unknown>
  return { ...out, created_at: iso(u.createdAt) }
}

// Posts near a clash, as the API shows them. A key limited to one brand still learns there's another post on the
// shared account at that time, but not which post, title, or brand it belongs to.
export function v1ClashNear(key: V1Key, others: { contentId: string, title: string | null, brand: string | null, brandId: string | null, scheduledAt: number }[]) {
  return others.map((o) => {
    const hidden = key.brandId && o.brandId !== key.brandId
    return { content_id: hidden ? null : o.contentId, title: hidden ? null : o.title, brand: hidden ? null : o.brand, scheduled_at: iso(o.scheduledAt) }
  })
}
