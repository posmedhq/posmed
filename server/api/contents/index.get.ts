// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { CONTENT_STATUS_FILTERS, type ContentStatusFilter, loadContents } from '../../publishing/views'

// Latest videos with their targets, for the "Video" page.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const query = getQuery(event)
  const brandId = typeof query.brand === 'string' && query.brand ? query.brand : undefined
  const status = typeof query.status === 'string' && query.status in CONTENT_STATUS_FILTERS ? query.status as ContentStatusFilter : undefined
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 100) || undefined : undefined
  return { contents: await loadContents(getDb(event), ctx.workspace.id, { brandId, status, search, limit: 100 }) }
})
