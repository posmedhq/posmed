// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { removeUpload } from '../../../../media/upload-ops'

// Deletes an upload and its file.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  await removeUpload(event, key, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
