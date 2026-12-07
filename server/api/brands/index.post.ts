// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { brandChannels, brands } from '../../db/schema'

// Creates a brand. Owners and editors both can, since editors manage videos, schedules, and brands.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const { input, fields } = parseBrandInput(body, await workspaceChannelIds(db, ctx.workspace.id))
  if (!input) throw apiError(422, 'invalid_input', { fields })
  if (!await canAddBrand(db, ctx.workspace.id)) throw apiError(403, 'brand_limit')
  const slug = await resolveBrandSlug(db, ctx.workspace.id, input)
  if (!slug) throw apiError(422, 'invalid_input', { fields: { slug: 'slug_taken' } })

  const now = Date.now()
  const id = ulid(now)
  try {
    await batch(db, [
      db.insert(brands).values({ id, workspaceId: ctx.workspace.id, slug, name: input.name, timezone: input.timezone, createdAt: now, updatedAt: now }),
      db.insert(brandChannels).values(brandChannelValues(id, input, now)),
    ])
  }
  catch (err) {
    // If two concurrent requests use the same slug, the unique index rejects the second one.
    if (isUniqueViolation(err)) throw apiError(422, 'invalid_input', { fields: { slug: 'slug_taken' } })
    throw err
  }
  const [brand] = await loadBrands(db, ctx.workspace.id, id)
  return { brand }
})
