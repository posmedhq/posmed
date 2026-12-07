// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { contents } from '../../../db/schema'

// Content video via signed URL (see signedVideoUrl), for TikTok PULL_FROM_URL. No login, because TikTok's
// server does the download. Streamed with range support from whichever storage holds the file.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const query = getQuery(event)
  if (!await verifyMediaSignature(event, `video/${id}`, Number(query.exp), String(query.sig ?? ''))) throw apiError(404, 'not_found')
  const [content] = await getDb(event).select({ workspaceId: contents.workspaceId, videoPath: contents.videoPath, mime: contents.mime, storageRef: contents.storageRef })
    .from(contents).where(eq(contents.id, id)).limit(1)
  if (!content?.videoPath) throw apiError(404, 'not_found')
  const storage = await storageAt(event, content.workspaceId, content.storageRef)
  const info = storage ? await storage.head(content.videoPath) : null
  if (!storage || !info) throw apiError(404, 'not_found')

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
    'cache-control': 'private, no-store',
    ...(range ? { 'content-range': `bytes ${start}-${end}/${info.size}` } : {}),
  })
  if (range) setResponseStatus(event, 206)
  if (event.method === 'HEAD') return null
  return sendStream(event, await storage.getRangeStream(content.videoPath, start, end - start + 1))
})
