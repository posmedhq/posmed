// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadSchedule } from '../../publishing/views'

// Targets in a time range for the "Jadwal" calendar. The range is capped at 62 days.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const query = getQuery(event)
  const from = Number(query.from)
  const to = Number(query.to)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 62 * 86_400_000) throw apiError(422, 'invalid_input', { fields: { range: 'invalid_range' } })
  const brandId = typeof query.brand === 'string' && query.brand ? query.brand : undefined
  return { targets: await loadSchedule(getDb(event), ctx.workspace.id, from, to, brandId) }
})
