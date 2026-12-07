// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { startUpload } from '../../../media/upload-ops'

// Requests a video upload. Body filename, size (bytes), content_type video/mp4. The response is mode single,
// multipart, or local with the destination URL, see the OpenAPI spec.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  return snakeKeys(await snakeFields(() => startUpload(event, key, { filename: body.filename, size: body.size, contentType: body.content_type }, '/api/v1')))
})
