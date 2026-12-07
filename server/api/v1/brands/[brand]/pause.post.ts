// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { pauseBrand } from '../../../../publishing/brand-pause'

// Pauses a brand. The worker holds its scheduled targets until the brand is resumed. Pausing an already paused
// brand changes nothing.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const brand = await brandForKey(db, key, getRouterParam(event, 'brand') ?? '')
  const res = await pauseBrand(db, key.workspaceId, brand.id)
  if (!res.ok) throw apiError(res.status, res.code)
  return { brand: brand.slug, paused_at: iso(res.pausedAt), held: res.held }
})
