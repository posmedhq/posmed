// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brands, images } from '../../../db/schema'

// Replaces the brand logo. The old image is deleted in the same batch.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [brand] = await db.select().from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!brand) throw apiError(404, 'not_found')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const image = parseImageInput(body.image)
  if (!image) throw apiError(422, 'invalid_input', { fields: { image: 'invalid_image' } })
  const imageId = newImageId()
  const now = Date.now()
  await batch(db, [
    db.insert(images).values(imageValues(imageId, image, ctx.user.id, now)),
    db.update(brands).set({ logoPath: imageId, updatedAt: now }).where(eq(brands.id, id)),
    ...(brand.logoPath ? [deleteImageQuery(db, brand.logoPath)] : []),
  ])
  return { logoUrl: imageUrl(imageId) }
})
