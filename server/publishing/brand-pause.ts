// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, count, eq, isNotNull } from 'drizzle-orm'
import { brands, contents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { rescheduleTarget } from './targets'

// Per-brand pause. While a brand is paused, the worker doesn't pick up its `scheduled`
// targets (see runPublishing in engine.ts). Targets already `publishing` still finish, since the video is halfway
// to the platform. A YouTube video already uploaded with a publish time also still goes live from YouTube's side.
//
// On resume, every scheduled target of the brand shifts by the same whole number of days, just enough that the
// earliest target whose time passed during the pause lands in the future again. Times of day and spacing between
// videos stay the same. If nothing was missed, nothing moves.

const DAY = 86_400_000

export type PauseResult = { ok: true, pausedAt: number | null, held: number } | { ok: false, status: number, code: string }

async function loadBrand(db: Db, workspaceId: string, brandId: string) {
  const [row] = await db.select().from(brands).where(and(eq(brands.id, brandId), eq(brands.workspaceId, workspaceId))).limit(1)
  return row ?? null
}

function heldTargets(db: Db, workspaceId: string, brandId: string) {
  return db.select({ id: targets.id, scheduledAt: targets.scheduledAt }).from(targets)
    .innerJoin(contents, eq(contents.id, targets.contentId))
    .where(and(eq(targets.workspaceId, workspaceId), eq(contents.brandId, brandId), eq(targets.status, 'scheduled')))
    .orderBy(asc(targets.scheduledAt))
}

// Scheduled target count per paused brand, for Beranda.
export async function pausedBrands(db: Db, workspaceId: string) {
  return await db.select({ id: brands.id, name: brands.name, pausedAt: brands.pausedAt, held: count(targets.id) }).from(brands)
    .leftJoin(contents, eq(contents.brandId, brands.id))
    .leftJoin(targets, and(eq(targets.contentId, contents.id), eq(targets.status, 'scheduled')))
    .where(and(eq(brands.workspaceId, workspaceId), isNotNull(brands.pausedAt)))
    .groupBy(brands.id)
    .orderBy(asc(brands.name))
}

// Whole days needed to bring the earliest target back into the future.
export function resumeShiftDays(earliest: number | undefined, now: number) {
  if (earliest === undefined || earliest >= now) return 0
  return Math.ceil((now - earliest) / DAY)
}

export async function pauseBrand(db: Db, workspaceId: string, brandId: string, now = Date.now()): Promise<PauseResult> {
  const brand = await loadBrand(db, workspaceId, brandId)
  if (!brand) return { ok: false, status: 404, code: 'not_found' }
  const held = (await heldTargets(db, workspaceId, brandId)).length
  if (brand.pausedAt) return { ok: true, pausedAt: brand.pausedAt, held }
  await db.update(brands).set({ pausedAt: now, updatedAt: now }).where(eq(brands.id, brandId))
  return { ok: true, pausedAt: now, held }
}

export interface ResumePlan { days: number, count: number }
export type ResumeResult = { ok: true, days: number, shifted: number, skipped: { targetId: string, code: string }[] } | { ok: false, status: number, code: string }

// Preview before resuming, for the confirmation text.
export async function resumePlan(db: Db, workspaceId: string, brandId: string, now = Date.now()): Promise<ResumePlan | null> {
  const brand = await loadBrand(db, workspaceId, brandId)
  if (!brand) return null
  const rows = await heldTargets(db, workspaceId, brandId)
  const days = resumeShiftDays(rows[0]?.scheduledAt, now)
  return { days, count: days ? rows.length : 0 }
}

export async function resumeBrand(db: Db, workspaceId: string, brandId: string, actor: string | null, now = Date.now(), horizonDays?: number): Promise<ResumeResult> {
  const brand = await loadBrand(db, workspaceId, brandId)
  if (!brand) return { ok: false, status: 404, code: 'not_found' }
  if (!brand.pausedAt) return { ok: true, days: 0, shifted: 0, skipped: [] }
  const rows = await heldTargets(db, workspaceId, brandId)
  const days = resumeShiftDays(rows[0]?.scheduledAt, now)
  const skipped: { targetId: string, code: string }[] = []
  let shifted = 0
  if (days) {
    // Shift from the latest first, so the order stays intact even if one shift fails.
    for (const r of [...rows].reverse()) {
      const res = await rescheduleTarget(db, workspaceId, r.id, r.scheduledAt + days * DAY, actor, 'bulk_shift', now, horizonDays)
      if (res.ok) shifted++
      else skipped.push({ targetId: r.id, code: res.code })
    }
  }
  // The pause is lifted last, so the worker can't grab a target that hasn't been shifted yet.
  await db.update(brands).set({ pausedAt: null, updatedAt: now }).where(eq(brands.id, brandId))
  return { ok: true, days, shifted, skipped }
}
