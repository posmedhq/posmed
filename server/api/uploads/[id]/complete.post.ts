// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { completeUpload } from '../../../media/upload-ops'

// Completes an upload from the dashboard. Body parts [{ partNumber, etag }] for multipart.
export default defineEventHandler(async (event) => {
  const actor = await requireSessionActor(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const parts = Array.isArray(body.parts) ? body.parts as { partNumber: unknown, etag: unknown }[] : []
  return { upload: await completeUpload(event, actor, getRouterParam(event, 'id') ?? '', parts) }
})
