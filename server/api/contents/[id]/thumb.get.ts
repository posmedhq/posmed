// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { contents } from '../../../db/schema'

// Content thumbnail for the post list: the permanent thumbnail, or the cover while it still exists. The URL
// contains the file name, so the browser can cache it for a long time.
const PRESIGN_TTL = 60 * 60

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [content] = await getDb(event).select({ thumbPath: contents.thumbPath, coverPath: contents.coverPath, storageRef: contents.storageRef }).from(contents)
    .where(and(eq(contents.id, id), eq(contents.workspaceId, ctx.workspace.id))).limit(1)
  const key = content?.thumbPath ?? content?.coverPath
  if (!key) throw apiError(404, 'not_found')
  const storage = await storageAt(event, ctx.workspace.id, content!.storageRef)
  if (!storage) throw apiError(404, 'not_found')

  const url = await storage.presignGet(key, PRESIGN_TTL)
  if (url) return sendRedirect(event, url, 302)
  const file = await storage.get(key)
  if (!file) throw apiError(404, 'not_found')
  setResponseHeaders(event, {
    'content-type': key.endsWith('.png') ? 'image/png' : 'image/jpeg',
    'cache-control': 'private, max-age=86400',
  })
  return new Uint8Array(await file.arrayBuffer())
})
