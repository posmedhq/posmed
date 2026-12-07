// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brands, calendarFeeds } from '../../../db/schema'

// Deletes a brand. Its social accounts stay connected, only the grouping goes away. Brand-specific calendar feeds
// are deleted explicitly, because libSQL in Docker doesn't run ON DELETE CASCADE the way D1 does.
export default defineEventHandler(async (event) => {
  // Owner-only: on D1 the delete cascades to API keys limited to this brand, which only owners manage.
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [brand] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!brand) throw apiError(404, 'not_found')
  await db.delete(calendarFeeds).where(eq(calendarFeeds.brandId, brand.id))
  await db.delete(brands).where(eq(brands.id, brand.id))
  return { ok: true }
})
