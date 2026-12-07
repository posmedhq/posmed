// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { shiftTargets } from '../../../publishing/targets'

// Bulk shift: every unsent target in the time range moves by some number of days, keeping the time of day.
// Body days (integer, not 0, at most 365 either way), from (default now) and optional to, ISO 8601 or
// UTC milliseconds, optional brand (slug or id) and platforms. dry_run true only counts.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const days = Number(body.days)
  const from = body.from === undefined || body.from === null ? Date.now() : parseTime(body.from)
  const to = body.to === undefined || body.to === null ? null : parseTime(body.to)
  const fields: Record<string, string> = {}
  if (!Number.isInteger(days) || days === 0 || Math.abs(days) > 365) fields.days = 'invalid'
  if (from === null) fields.from = 'invalid'
  if (body.to !== undefined && body.to !== null && (to === null || (from !== null && to <= from))) fields.to = 'invalid'
  if (body.platforms !== undefined && !Array.isArray(body.platforms)) fields.platforms = 'invalid'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  const brandId = typeof body.brand === 'string' && body.brand
    ? (await brandForKey(db, key, body.brand)).id
    : key.brandId
  const res = await shiftTargets(db, key.workspaceId, {
    days,
    from: from!,
    to,
    brandId,
    platforms: Array.isArray(body.platforms) ? body.platforms.map(String) : null,
    dryRun: body.dry_run === true,
  }, key.userId, Date.now(), await scheduleHorizonDays(event, key.workspaceId))
  return {
    dry_run: body.dry_run === true,
    count: res.count,
    shifted: res.shifted,
    skipped: res.skipped.map(s => ({ target_id: s.targetId, code: s.code })),
  }
})
