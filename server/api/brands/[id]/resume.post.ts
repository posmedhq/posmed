// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { resumeBrand, resumePlan } from '../../../publishing/brand-pause'

// Resumes a paused brand. Targets whose time passed during the pause are shifted, along with the targets after
// them, by whole days. Body dryRun true only counts how many days and how many targets would shift.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  if (body.dryRun === true) {
    const plan = await resumePlan(db, ctx.workspace.id, id)
    if (!plan) throw apiError(404, 'not_found')
    return plan
  }
  const res = await resumeBrand(db, ctx.workspace.id, id, ctx.user.id, Date.now(), await scheduleHorizonDays(event, ctx.workspace.id))
  if (!res.ok) throw apiError(res.status, res.code)
  return { days: res.days, shifted: res.shifted, skipped: res.skipped }
})
