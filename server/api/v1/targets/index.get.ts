// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { TARGET_STATUSES } from '../../../db/schema'
import { loadSchedule } from '../../../publishing/views'

const DAY = 86_400_000

// Schedule: targets in a time range, earliest first. from and to are ISO 8601 or UTC milliseconds,
// default 7 days from now, at most 62 days. Optional brand (slug or id) and status (comma separated).
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const query = getQuery(event)
  const fields: Record<string, string> = {}
  const from = query.from === undefined ? Date.now() : parseTime(query.from)
  if (from === null) fields.from = 'invalid'
  const to = query.to === undefined ? (from ?? 0) + 7 * DAY : parseTime(query.to)
  if (to === null) fields.to = 'invalid'
  else if (from !== null && (to <= from || to - from > 62 * DAY)) fields.to = 'invalid_range'
  const statuses = typeof query.status === 'string' && query.status ? query.status.split(',').map(s => s.trim()) : null
  if (statuses?.some(s => !(TARGET_STATUSES as readonly string[]).includes(s))) fields.status = 'invalid'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  const brandId = typeof query.brand === 'string' && query.brand
    ? (await brandForKey(db, key, query.brand)).id
    : key.brandId ?? undefined
  const rows = await loadSchedule(db, key.workspaceId, from!, to!, brandId)
  return {
    from: iso(from),
    to: iso(to),
    targets: rows
      .filter(t => !statuses || statuses.includes(t.status))
      .map(t => ({ ...v1Target(t), title: t.title, brand: t.brand ? { id: t.brand.id, name: t.brand.name } : null })),
  }
})
