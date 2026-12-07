// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { apiKeys, brands } from '../../db/schema'

// Creates an API key. The full key is returned only here, after that only the prefix is visible.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : ''
  const brandId = typeof body.brandId === 'string' && body.brandId ? body.brandId : null
  if (!name) throw apiError(422, 'invalid_input', { fields: { name: 'required' } })
  if (brandId) {
    const [brand] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, brandId), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
    if (!brand) throw apiError(422, 'invalid_input', { fields: { brandId: 'required' } })
  }
  const { key, prefix, hash } = await generateApiKey()
  const now = Date.now()
  const id = ulid(now)
  await db.insert(apiKeys).values({ id, workspaceId: ctx.workspace.id, name, prefix, keyHash: hash, brandId, createdBy: ctx.user.id, createdAt: now })
  return { id, key, prefix }
})
