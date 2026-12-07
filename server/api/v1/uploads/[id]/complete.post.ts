// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { completeUpload } from '../../../../media/upload-ops'

// Completes an upload. Body parts [{ part_number, etag }] for multipart. The video's MP4 header is read and checked
// against each platform's limits.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const parts = Array.isArray(body.parts)
    ? (body.parts as Record<string, unknown>[]).map(p => ({ partNumber: p?.part_number, etag: p?.etag }))
    : []
  return { upload: v1Upload(await snakeFields(() => completeUpload(event, key, getRouterParam(event, 'id') ?? '', parts))) }
})
