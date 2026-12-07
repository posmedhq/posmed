// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadContents } from '../../../publishing/views'

// One post with the status of each target, for example to check whether it's live yet.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const [content] = await loadContents(getDb(event), key.workspaceId, { ids: [getRouterParam(event, 'id') ?? ''] })
  if (!content || (key.brandId && content.brand?.id !== key.brandId)) throw apiError(404, 'not_found')
  return { content: v1Content(content) }
})
