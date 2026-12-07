// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Post quotas from the workspace owner's plan, checked when something gets scheduled rather than when it's sent,
// so people find out while planning instead of at publish time. A post is one target, one video to one account.
// Counts cover every workspace the owner has, since a new workspace mustn't mean a fresh quota. Drafts, cancelled,
// expired, and failed targets don't count. Plans with NULL limits (CE) skip all of this.
//
//   posts_per_month  per billing period, monthly from users.billing_anchor_at
//   posts_per_day    per calendar day in WIB
//   youtube_daily    YouTube targets per calendar day in WIB
import { and, count, eq, gte, inArray, lt, notInArray } from 'drizzle-orm'
import { brands, channels, planLimits, targets, users, workspaces } from '../db/schema'
import { pooledBytes } from '../utils/storage-pool'
import type { Db } from '../db/types'

const COUNTED = ['scheduled', 'blocked_unverified', 'publishing', 'published', 'awaiting_manual'] as const
const WIB = 7 * 3_600_000
const DAY = 86_400_000

export type QuotaCode = 'post_limit_month' | 'post_limit_day' | 'youtube_limit_day'
export interface NewPost { scheduledAt: number, platform: string }

// The day in WIB that contains t, as [start, end) in UTC.
export function wibDay(t: number): [number, number] {
  const start = Math.floor((t + WIB) / DAY) * DAY - WIB
  return [start, start + DAY]
}

// The monthly billing period that contains t, counted from the anchor. Months that are shorter than the anchor's
// day end on their last day, like most billing systems.
export function billingPeriod(anchor: number, t: number): [number, number] {
  const a = new Date(anchor)
  const at = (k: number) => {
    const y = a.getUTCFullYear()
    const m = a.getUTCMonth() + k
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    return Date.UTC(y, m, Math.min(a.getUTCDate(), last), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds(), a.getUTCMilliseconds())
  }
  const d = new Date(t)
  let k = (d.getUTCFullYear() - a.getUTCFullYear()) * 12 + d.getUTCMonth() - a.getUTCMonth()
  if (at(k) > t) k--
  return [at(k), at(k + 1)]
}

async function ownerPlan(db: Db, workspaceId: string) {
  const [row] = await db.select({ ownerId: users.id, anchor: users.billingAnchorAt, month: planLimits.postsPerMonth, day: planLimits.postsPerDay, youtube: planLimits.youtubeDaily })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  return row ?? null
}

// Null when the new posts fit, otherwise which limit they'd cross. exclude: targets being moved or rescheduled, so
// they aren't counted twice.
export async function checkPostQuota(db: Db, workspaceId: string, posts: NewPost[], exclude: string[] = []): Promise<{ code: QuotaCode, limit: number } | null> {
  if (!posts.length) return null
  const plan = await ownerPlan(db, workspaceId)
  if (!plan || (plan.month === null && plan.day === null && plan.youtube === null)) return null
  const owned = (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerUserId, plan.ownerId))).map(w => w.id)

  const count = async ([from, to]: [number, number], platform?: string) => {
    const where = [inArray(targets.workspaceId, owned), inArray(targets.status, COUNTED), gte(targets.scheduledAt, from), lt(targets.scheduledAt, to)]
    if (platform) where.push(eq(targets.platform, platform as typeof targets.$inferSelect.platform))
    if (exclude.length) where.push(notInArray(targets.id, exclude))
    const rows = await db.select({ id: targets.id }).from(targets).where(and(...where))
    const fresh = posts.filter(p => p.scheduledAt >= from && p.scheduledAt < to && (!platform || p.platform === platform)).length
    return rows.length + fresh
  }

  // Each distinct period touched by the new posts is checked once.
  const periods = (fn: (t: number) => [number, number], list: NewPost[]) => [...new Map(list.map(p => fn(p.scheduledAt)).map(r => [r[0], r])).values()]
  if (plan.month !== null) {
    for (const period of periods(t => billingPeriod(plan.anchor, t), posts)) {
      if (await count(period) > plan.month) return { code: 'post_limit_month', limit: plan.month }
    }
  }
  if (plan.day !== null) {
    for (const day of periods(wibDay, posts)) {
      if (await count(day) > plan.day) return { code: 'post_limit_day', limit: plan.day }
    }
  }
  if (plan.youtube !== null) {
    for (const day of periods(wibDay, posts.filter(p => p.platform === 'youtube'))) {
      if (await count(day, 'youtube') > plan.youtube) return { code: 'youtube_limit_day', limit: plan.youtube }
    }
  }
  return null
}

// What the owner has used against each limit of their plan, for the dashboard. Null when the plan has no limits at
// all (CE), so the card isn't shown there. Each entry is null when that limit is unlimited.
export async function planUsage(db: Db, workspaceId: string, now: number) {
  const [row] = await db.select({ ownerId: users.id, anchor: users.billingAnchorAt, limits: planLimits })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!row) return null
  const l = row.limits
  if ([l.postsPerMonth, l.postsPerDay, l.youtubeDaily, l.maxBrands, l.maxChannels, l.storageMb].every(v => v === null)) return null
  const owned = (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerUserId, row.ownerId))).map(w => w.id)
  const posts = async ([from, to]: [number, number], platform?: string) => {
    const where = [inArray(targets.workspaceId, owned), inArray(targets.status, COUNTED), gte(targets.scheduledAt, from), lt(targets.scheduledAt, to)]
    if (platform) where.push(eq(targets.platform, platform as typeof targets.$inferSelect.platform))
    const [r] = await db.select({ n: count() }).from(targets).where(and(...where))
    return r?.n ?? 0
  }
  const period = billingPeriod(row.anchor, now)
  const day = wibDay(now)
  const pair = async (limit: number | null, used: () => Promise<number>) => limit === null ? null : { used: await used(), limit }
  return {
    plan: l.plan,
    periodEnd: period[1],
    postsMonth: await pair(l.postsPerMonth, () => posts(period)),
    postsDay: await pair(l.postsPerDay, () => posts(day)),
    youtubeDay: await pair(l.youtubeDaily, () => posts(day, 'youtube')),
    // Brands count per workspace, social accounts across every workspace the owner has, same as the checks.
    brands: await pair(l.maxBrands, async () => (await db.select({ n: count() }).from(brands).where(eq(brands.workspaceId, workspaceId)))[0]?.n ?? 0),
    channels: await pair(l.maxChannels, async () => (await db.select({ n: count() }).from(channels).where(inArray(channels.workspaceId, owned)))[0]?.n ?? 0),
    storageMb: await pair(l.storageMb, async () => Math.round(await pooledBytes(db, row.ownerId) / 1024 / 1024)),
  }
}
