// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gt, inArray, lt, ne } from 'drizzle-orm'
import { brands, contents, targets } from '../db/schema'
import type { Db } from '../db/types'

// Clash warning. The same account shouldn't get two posts within 30 minutes, for example
// a shop account used by two brands. Posmed only warns and suggests a free slot, it doesn't refuse.
// Posts from the same brand count too, since two videos at the same default time are just as cramped.

export const CLASH_WINDOW_MS = 30 * 60_000
// Statuses that will actually go or have gone live. Drafts and cancelled ones don't count.
const LIVE = ['scheduled', 'publishing', 'awaiting_manual', 'published', 'blocked_unverified'] as const

export interface ClashSlot { channelId: string, at: number }
export interface ClashOther { targetId: string, contentId: string, title: string | null, brand: string | null, brandId: string | null, scheduledAt: number }
export interface Clash { channelId: string, at: number, others: ClashOther[], suggestion: number }

// Nearest free slot after `at`: exactly 30 minutes after the latest clashing post, repeated until
// nothing is too close anymore.
export function suggestFreeTime(at: number, taken: number[]) {
  let candidate = at
  for (let i = 0; i <= taken.length; i++) {
    const near = taken.filter(t => Math.abs(t - candidate) < CLASH_WINDOW_MS)
    if (!near.length) return candidate
    candidate = Math.max(...near) + CLASH_WINDOW_MS
  }
  return candidate
}

export async function findClashes(db: Db, workspaceId: string, slots: ClashSlot[], opts: { excludeContentId?: string, excludeTargetId?: string } = {}): Promise<Clash[]> {
  const valid = slots.filter(s => s.channelId && Number.isFinite(s.at))
  if (!valid.length) return []
  // One query for all accounts, with a range wide enough to also work out the suggested time.
  const min = Math.min(...valid.map(s => s.at)) - CLASH_WINDOW_MS
  const max = Math.max(...valid.map(s => s.at)) + 24 * 3_600_000
  const rows = await db.select({
    targetId: targets.id,
    contentId: targets.contentId,
    channelId: targets.channelId,
    scheduledAt: targets.scheduledAt,
    title: contents.title,
    text: contents.text,
    brand: brands.name,
    brandId: contents.brandId,
  }).from(targets)
    .innerJoin(contents, eq(contents.id, targets.contentId))
    .leftJoin(brands, eq(brands.id, contents.brandId))
    .where(and(
      eq(targets.workspaceId, workspaceId),
      inArray(targets.channelId, [...new Set(valid.map(s => s.channelId))]),
      inArray(targets.status, [...LIVE]),
      gt(targets.scheduledAt, min),
      lt(targets.scheduledAt, max),
      ...(opts.excludeContentId ? [ne(targets.contentId, opts.excludeContentId)] : []),
      ...(opts.excludeTargetId ? [ne(targets.id, opts.excludeTargetId)] : []),
    ))

  const clashes: Clash[] = []
  for (const slot of valid) {
    const sameChannel = rows.filter(r => r.channelId === slot.channelId)
    const others = sameChannel.filter(r => Math.abs(r.scheduledAt - slot.at) < CLASH_WINDOW_MS)
    if (!others.length) continue
    clashes.push({
      channelId: slot.channelId,
      at: slot.at,
      others: others.sort((a, b) => a.scheduledAt - b.scheduledAt).map(r => ({
        targetId: r.targetId,
        contentId: r.contentId,
        title: r.title ?? r.text?.slice(0, 80) ?? null,
        brand: r.brand ?? null,
        brandId: r.brandId ?? null,
        scheduledAt: r.scheduledAt,
      })),
      suggestion: suggestFreeTime(slot.at, sameChannel.map(r => r.scheduledAt)),
    })
  }
  return clashes
}
