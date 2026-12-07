// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brandChannels, brands } from '../../../../db/schema'

// Changes one account's default time in one brand, from the brand detail page.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const channelId = getRouterParam(event, 'channelId') ?? ''
  const [brand] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!brand) throw apiError(404, 'not_found')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const defaultTime = validTime(body.defaultTime)
  if (!defaultTime) throw apiError(422, 'invalid_input', { fields: { defaultTime: 'invalid_time' } })
  const res = await db.update(brandChannels).set({ defaultTime })
    .where(and(eq(brandChannels.brandId, id), eq(brandChannels.channelId, channelId))).returning({ channelId: brandChannels.channelId })
  if (!res.length) throw apiError(404, 'not_found')
  await db.update(brands).set({ updatedAt: Date.now() }).where(eq(brands.id, id))
  return { ok: true, defaultTime }
})
