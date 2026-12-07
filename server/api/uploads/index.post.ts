// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { startUpload } from '../../media/upload-ops'

// Requests a video upload from the dashboard. The logic is in server/media/upload-ops.ts, also used by /api/v1.
export default defineEventHandler(async (event) => {
  const actor = await requireSessionActor(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  return await startUpload(event, actor, { filename: body.filename, size: body.size, contentType: body.contentType }, '/api')
})
