// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadContents } from '../../../publishing/views'
import { deleteContent } from '../../../publishing/delete-content'

// Deletes a post and its schedule. Unpublished schedules are not sent, posts already published stay on the
// platform. Rejected with 409 content_publishing if any target is being sent.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  const [content] = await loadContents(db, key.workspaceId, { ids: [id] })
  if (!content || (key.brandId && content.brand?.id !== key.brandId)) throw apiError(404, 'not_found')
  const res = await deleteContent(db, key.workspaceId, id, fileRemover(event))
  if (!res.ok) throw apiError(res.status, res.code)
  return { deleted: true }
})
