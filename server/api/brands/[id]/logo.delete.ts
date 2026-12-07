// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brands } from '../../../db/schema'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [brand] = await db.select().from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!brand) throw apiError(404, 'not_found')
  if (brand.logoPath) {
    await batch(db, [
      db.update(brands).set({ logoPath: null, updatedAt: Date.now() }).where(eq(brands.id, id)),
      deleteImageQuery(db, brand.logoPath),
    ])
  }
  return { ok: true }
})
