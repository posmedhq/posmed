// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { resumeBrand, resumePlan } from '../../../../publishing/brand-pause'

// Resumes a paused brand. Targets whose time passed during the pause are shifted, along with the targets after
// them, by whole days. dry_run true only counts how many days and how many targets would shift.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const brand = await brandForKey(db, key, getRouterParam(event, 'brand') ?? '')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  if (body.dry_run === true) {
    const plan = await resumePlan(db, key.workspaceId, brand.id)
    if (!plan) throw apiError(404, 'brand_not_found')
    return { dry_run: true, brand: brand.slug, days: plan.days, count: plan.count }
  }
  const res = await resumeBrand(db, key.workspaceId, brand.id, key.userId, Date.now(), await scheduleHorizonDays(event, key.workspaceId))
  if (!res.ok) throw apiError(res.status, res.code)
  return { brand: brand.slug, days: res.days, shifted: res.shifted, skipped: res.skipped.map(s => ({ target_id: s.targetId, code: s.code })) }
})
