// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brands, calendarFeeds } from '../../db/schema'

// Creates a calendar feed. Any team member can create their own. The address with the token is returned only
// here, the database keeps its hash.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  await requireWebhookPlan(event, ctx.workspace.id)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : ''
  const brandId = typeof body.brandId === 'string' && body.brandId ? body.brandId : null
  if (!name) throw apiError(422, 'invalid_input', { fields: { name: 'required' } })
  if (brandId) {
    const [brand] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, brandId), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
    if (!brand) throw apiError(422, 'invalid_input', { fields: { brandId: 'required' } })
  }
  const token = randomToken(24)
  const now = Date.now()
  const id = ulid(now)
  await db.insert(calendarFeeds).values({ id, workspaceId: ctx.workspace.id, brandId, tokenHash: await sha256Hex(token), name, createdBy: ctx.user.id, createdAt: now })
  return { id, url: `${publicOrigin(event)}/api/workspaces/${ctx.workspace.id}/schedule.ics?token=${token}` }
})
