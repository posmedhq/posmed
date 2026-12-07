// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { uploads } from '../../db/schema'
import { THUMB_MAX_BYTES, THUMB_MAX_SIDE, imageInfo } from '../../media/image'
import { verifiedStorage } from '../../media/upload-ops'

// Permanent thumbnail (JPEG 180×320, about 10 to 20 KB) the browser makes from the cover or a video frame.
// Kept forever, even after retention deletes the video, so old posts in the list still have a picture.
export default defineEventHandler(async (event) => {
  const ctx = await requireSessionActor(event)
  const bytes = await readSmallBody(event, THUMB_MAX_BYTES, 'thumb', 'thumb_too_large')
  if (!bytes) throw apiError(422, 'invalid_input', { fields: { thumb: 'required' } })
  const info = imageInfo(bytes)
  if (!info || info.type !== 'image/jpeg') throw apiError(422, 'invalid_input', { fields: { thumb: 'thumb_type' } })
  if (Math.max(info.width, info.height) > THUMB_MAX_SIDE) throw apiError(422, 'invalid_input', { fields: { thumb: 'thumb_too_large' } })

  const { ref, storage } = await verifiedStorage(event, ctx.workspaceId, bytes.length, 'image')

  const now = Date.now()
  const id = ulid(now)
  const key = `w/${ctx.workspaceId}/t/${id}.jpg`
  await storage.put(key, bytes, { contentType: 'image/jpeg', contentLength: bytes.length })
  await getDb(event).insert(uploads).values({
    id,
    workspaceId: ctx.workspaceId,
    createdBy: ctx.userId,
    storageDriver: ref,
    key,
    filename: 'thumb.jpg',
    contentType: 'image/jpeg',
    sizeBytes: bytes.length,
    mode: 'single',
    status: 'ready',
    infoJson: JSON.stringify({ width: info.width, height: info.height }),
    createdAt: now,
    completedAt: now,
    expiresAt: now,
  })
  return { id, width: info.width, height: info.height, sizeBytes: bytes.length }
})
