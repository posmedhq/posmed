// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { createContent, type ContentInput } from '../../publishing/contents'
import { loadContents } from '../../publishing/views'
import { parsePhotoInput } from '../../publishing/contents'

// The dashboard's create video form. Uses the same function as POST /api/v1/ingest.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const input: ContentInput = {
    brandId: String(body.brandId ?? ''),
    uploadId: typeof body.uploadId === 'string' ? body.uploadId : null,
    photos: parsePhotoInput(body.photos),
    coverUploadId: typeof body.coverUploadId === 'string' && body.coverUploadId ? body.coverUploadId : null,
    thumbUploadId: typeof body.thumbUploadId === 'string' && body.thumbUploadId ? body.thumbUploadId : null,
    title: body.title as string | null,
    text: body.text as string | null,
    hashtags: body.hashtags as string | null,
    platformText: (body.platformText ?? {}) as ContentInput['platformText'],
    tiktok: (body.tiktok ?? null) as ContentInput['tiktok'],
    youtube: (body.youtube ?? null) as ContentInput['youtube'],
    tiktokDirect: await tiktokDirect(event, ctx.workspace.id),
    publishDate: body.publishDate as string | null,
    channels: (body.channels ?? {}) as ContentInput['channels'],
    status: body.status === 'draft' ? 'draft' : 'scheduled',
    source: 'manual',
    publicMedia: !!reachableOrigin(event),
    createdBy: ctx.user.id,
  }
  const res = await createContent(getDb(event), ctx.workspace.id, input, Date.now(), await scheduleHorizonDays(event, ctx.workspace.id))
  if (!res.ok) throw apiError(res.status, res.code, res.fields ? { fields: res.fields } : {})
  const [content] = await loadContents(getDb(event), ctx.workspace.id, { ids: [res.contentId] })
  return { content, skipped: res.skipped }
})
