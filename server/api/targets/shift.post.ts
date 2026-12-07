// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { shiftTargets } from '../../publishing/targets'

// Bulk shift from "Jadwal". Body: days (integer, not 0, at most 365 either way), from and to in milliseconds,
// optional brandId and platforms, dryRun to only count.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const days = Number(body.days)
  const from = Number(body.from)
  const to = body.to === undefined || body.to === null ? null : Number(body.to)
  const fields: Record<string, string> = {}
  if (!Number.isInteger(days) || days === 0 || Math.abs(days) > 365) fields.days = 'invalid'
  if (!Number.isFinite(from)) fields.from = 'invalid'
  if (to !== null && (!Number.isFinite(to) || to <= from)) fields.to = 'invalid'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  const platforms = Array.isArray(body.platforms) ? body.platforms.map(String) : null
  const brandId = typeof body.brandId === 'string' && body.brandId ? body.brandId : null
  return await shiftTargets(getDb(event), ctx.workspace.id, { days, from, to, brandId, platforms, dryRun: body.dryRun === true }, ctx.user.id, Date.now(), await scheduleHorizonDays(event, ctx.workspace.id))
})
