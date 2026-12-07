// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadContents } from '../../../publishing/views'

// Latest posts with their targets. Query brand (slug or id) and limit (1 to 100, default 20).
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const query = getQuery(event)
  const limit = query.limit === undefined ? 20 : Number(query.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw apiError(422, 'invalid_input', { fields: { limit: 'invalid' } })
  const brandId = typeof query.brand === 'string' && query.brand
    ? (await brandForKey(db, key, query.brand)).id
    : key.brandId ?? undefined
  return { contents: (await loadContents(db, key.workspaceId, { brandId, limit })).map(v1Content) }
})
