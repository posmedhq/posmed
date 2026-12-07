// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { writeLocalUpload } from '../../../../media/upload-ops'

// Upload destination for the server disk (CE Docker). The body is the raw file, Content-Length must equal size.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  await snakeFields(() => writeLocalUpload(event, key, getRouterParam(event, 'id') ?? ''))
  return { ok: true }
})
