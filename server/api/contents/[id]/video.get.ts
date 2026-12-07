// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { contents } from '../../../db/schema'

// Content video for the dashboard preview (the TikTok panel requires a preview before posting). From a bucket it
// redirects to a temporary read URL, from disk it's served by range so the player can seek without
// downloading the whole file.
const PRESIGN_TTL = 60 * 60

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [content] = await getDb(event).select({ videoPath: contents.videoPath, mime: contents.mime, storageRef: contents.storageRef }).from(contents)
    .where(and(eq(contents.id, id), eq(contents.workspaceId, ctx.workspace.id))).limit(1)
  if (!content?.videoPath) throw apiError(404, 'not_found')
  const storage = await storageAt(event, ctx.workspace.id, content.storageRef)
  if (!storage) throw apiError(404, 'not_found')

  const url = await storage.presignGet(content.videoPath, PRESIGN_TTL)
  if (url) return sendRedirect(event, url, 302)

  const info = await storage.head(content.videoPath)
  if (!info) throw apiError(404, 'not_found')
  const range = parseRange(getRequestHeader(event, 'range'), info.size)
  if (range === 'invalid') {
    setResponseHeader(event, 'content-range', `bytes */${info.size}`)
    throw createError({ statusCode: 416 })
  }
  const { start, end } = range ?? { start: 0, end: info.size - 1 }
  setResponseHeaders(event, {
    'content-type': content.mime ?? 'video/mp4',
    'accept-ranges': 'bytes',
    'content-length': end - start + 1,
    'cache-control': 'private, max-age=3600',
    ...(range ? { 'content-range': `bytes ${start}-${end}/${info.size}` } : {}),
  })
  if (range) setResponseStatus(event, 206)
  return sendStream(event, await storage.getRangeStream(content.videoPath, start, end - start + 1))
})
