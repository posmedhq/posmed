// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { brandChannels, brands } from '../../../db/schema'

// Changes the name, API ID, time zone, and the account list with its times. The account list is replaced wholesale
// from the form. Time changes only apply to new posts, since existing posts store their own times.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [existing] = await db.select().from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!existing) throw apiError(404, 'not_found')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  // An unchanged API ID is accepted as is, including old IDs created before the letters-and-digits-only rule.
  const keepSlug = body.slug === undefined || body.slug === existing.slug
  const { input, fields } = parseBrandInput({ ...body, slug: keepSlug ? undefined : body.slug }, await workspaceChannelIds(db, ctx.workspace.id))
  if (!input) throw apiError(422, 'invalid_input', { fields })
  const slug = keepSlug ? existing.slug : await resolveBrandSlug(db, ctx.workspace.id, input, id)
  if (!slug) throw apiError(422, 'invalid_input', { fields: { slug: 'slug_taken' } })

  const now = Date.now()
  try {
    await batch(db, [
      db.update(brands).set({ name: input.name, slug, timezone: input.timezone, updatedAt: now }).where(eq(brands.id, id)),
      db.delete(brandChannels).where(eq(brandChannels.brandId, id)),
      db.insert(brandChannels).values(brandChannelValues(id, input, now)),
    ])
  }
  catch (err) {
    if (isUniqueViolation(err)) throw apiError(422, 'invalid_input', { fields: { slug: 'slug_taken' } })
    throw err
  }
  const [brand] = await loadBrands(db, ctx.workspace.id, id)
  return { brand }
})
