// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { removeUpload } from '../../../media/upload-ops'

// Deletes an upload and its file, from the dashboard. ?reason=left_page marks files dropped because the upload page
// was left without saving, so the history tells them apart from a deliberate delete.
export default defineEventHandler(async (event) => {
  const actor = await requireSessionActor(event)
  const reason = getQuery(event).reason === 'left_page' ? 'left_page' : 'removed'
  await removeUpload(event, actor, getRouterParam(event, 'id') ?? '', reason)
  return { ok: true }
})
