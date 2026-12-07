// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq } from 'drizzle-orm'
import { brands, contents } from '../../../db/schema'
import { composeCaption, topHashtags } from '../../../publishing/caption'

// Hashtag suggestions for captions: hashtags from this brand's last 200 videos, most used first.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [brand] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, id), eq(brands.workspaceId, ctx.workspace.id))).limit(1)
  if (!brand) throw apiError(404, 'not_found')
  const rows = await db.select({ text: contents.text, hashtags: contents.hashtags }).from(contents)
    .where(and(eq(contents.workspaceId, ctx.workspace.id), eq(contents.brandId, id))).orderBy(desc(contents.createdAt)).limit(200)
  return { hashtags: topHashtags(rows.map(r => composeCaption(r.text, r.hashtags))) }
})
