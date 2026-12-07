// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { brandChannels, brands, channels, planLimits, users, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { validTimezone } from './auth-input'
import { imageUrl } from './images'

// Default times when an account is first added to a brand. Can be changed per brand.
export const DEFAULT_TIMES: Record<string, string> = { youtube: '07:00', instagram: '12:00', facebook: '12:00', threads: '12:00', tiktok: '19:00' }

export const BRAND_NAME_MAX = 60
export const BRAND_SLUG_MAX = 40
// API IDs are only lowercase a-z and digits, no symbols, so they're easy to type in the API and CLI.
const SLUG_RE = /^[a-z0-9]+$/

export function brandSlug(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, BRAND_SLUG_MAX - 4) || 'brand'
}

export function validTime(value: unknown): string | null {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null
}

export interface BrandInput {
  name: string
  slug: string | null
  timezone: string
  channels: { channelId: string, defaultTime: string }[]
}

// Validates the brand form. Accounts must belong to the same workspace, at least one, and no duplicates.
export function parseBrandInput(body: Record<string, unknown>, workspaceChannelIds: Set<string>): { input: BrandInput | null, fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  if (!name) fields.name = 'required'
  else if (name.length > BRAND_NAME_MAX) fields.name = 'too_long_text'

  const rawSlug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : ''
  if (rawSlug && (rawSlug.length > BRAND_SLUG_MAX || !SLUG_RE.test(rawSlug))) fields.slug = 'invalid_slug'

  const timezone = validTimezone(body.timezone)
  if (!timezone) fields.timezone = 'invalid_timezone'

  const list = Array.isArray(body.channels) ? body.channels : []
  const seen = new Set<string>()
  const picked: BrandInput['channels'] = []
  for (const item of list.slice(0, 100)) {
    const entry = item as Record<string, unknown> | null
    const channelId = typeof entry?.channelId === 'string' ? entry.channelId : ''
    const defaultTime = validTime(entry?.defaultTime)
    if (!workspaceChannelIds.has(channelId) || seen.has(channelId)) {
      fields.channels = 'invalid_channels'
      continue
    }
    if (!defaultTime) {
      fields.channels = 'invalid_time'
      continue
    }
    seen.add(channelId)
    picked.push({ channelId, defaultTime })
  }
  if (!picked.length && !fields.channels) fields.channels = 'channels_required'

  if (Object.keys(fields).length) return { input: null, fields }
  return { input: { name, slug: rawSlug || null, timezone: timezone!, channels: picked }, fields }
}

// Slug unique within the workspace. A hand-typed slug must be free, an automatic one gets a number if it's taken.
export async function resolveBrandSlug(db: Db, workspaceId: string, input: BrandInput, exceptBrandId?: string): Promise<string | null> {
  const rows = await db.select({ id: brands.id, slug: brands.slug }).from(brands).where(eq(brands.workspaceId, workspaceId))
  const taken = new Set(rows.filter(r => r.id !== exceptBrandId).map(r => r.slug))
  if (input.slug) return taken.has(input.slug) ? null : input.slug
  const base = brandSlug(input.name)
  if (!taken.has(base)) return base
  for (let i = 2; i < 1000; i++) {
    if (!taken.has(`${base}${i}`)) return `${base}${i}`
  }
  return null
}

// Brand count limit from the workspace owner's plan. NULL means unlimited, as on CE.
export async function canAddBrand(db: Db, workspaceId: string): Promise<boolean> {
  const [limit] = await db.select({ max: planLimits.maxBrands })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!limit || limit.max === null) return true
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(brands).where(eq(brands.workspaceId, workspaceId))
  return (count?.n ?? 0) < limit.max
}

export type BrandRow = typeof brands.$inferSelect

export interface BrandView {
  id: string
  slug: string
  name: string
  timezone: string
  logoUrl: string | null
  pausedAt: number | null
  createdAt: number
  channels: {
    id: string
    platform: string
    handle: string | null
    displayName: string
    avatarUrl: string | null
    status: string
    defaultTime: string
  }[]
}

// Brand with its accounts, ordered by each account's position in the brand.
export async function loadBrands(db: Db, workspaceId: string, brandId?: string): Promise<BrandView[]> {
  const rows = await db.select().from(brands)
    .where(brandId ? and(eq(brands.workspaceId, workspaceId), eq(brands.id, brandId)) : eq(brands.workspaceId, workspaceId))
    .orderBy(asc(brands.name))
  if (!rows.length) return []
  const links = await db.select({
    brandId: brandChannels.brandId,
    defaultTime: brandChannels.defaultTime,
    position: brandChannels.position,
    channel: channels,
  }).from(brandChannels)
    .innerJoin(channels, eq(channels.id, brandChannels.channelId))
    .where(inArray(brandChannels.brandId, rows.map(r => r.id)))
    .orderBy(asc(brandChannels.position))
  return rows.map(r => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    timezone: r.timezone,
    logoUrl: imageUrl(r.logoPath),
    pausedAt: r.pausedAt,
    createdAt: r.createdAt,
    channels: links.filter(l => l.brandId === r.id).map(l => ({
      id: l.channel.id,
      platform: l.channel.platform,
      handle: l.channel.handle,
      displayName: l.channel.displayName,
      avatarUrl: l.channel.avatarUrl,
      status: l.channel.status,
      defaultTime: l.defaultTime,
    })),
  }))
}

export async function workspaceChannelIds(db: Db, workspaceId: string): Promise<Set<string>> {
  const rows = await db.select({ id: channels.id }).from(channels).where(eq(channels.workspaceId, workspaceId))
  return new Set(rows.map(r => r.id))
}

// brand_channels rows for one brand, in the order picked in the form.
export function brandChannelValues(brandId: string, input: BrandInput, now: number) {
  return input.channels.map((c, i) => ({ brandId, channelId: c.channelId, defaultTime: c.defaultTime, position: i, createdAt: now }))
}
