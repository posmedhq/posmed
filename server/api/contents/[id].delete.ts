// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { deleteContent } from '../../publishing/delete-content'

// Delete a video or photo post from the dashboard, with its files. Posts already published stay on the platform.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const res = await deleteContent(getDb(event), ctx.workspace.id, getRouterParam(event, 'id') ?? '', fileRemover(event))
  if (!res.ok) throw apiError(res.status, res.code)
  return { ok: true }
})
