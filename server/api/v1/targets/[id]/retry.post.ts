// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { retryTarget } from '../../../../publishing/targets'
import { loadContents } from '../../../../publishing/views'

// Retries a failed or expired target. Rejected if retention has already deleted the media file.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  await assertTargetForKey(db, key, id)
  const res = await retryTarget(db, key.workspaceId, id, key.userId)
  if (!res.ok) throw apiError(res.status, res.code)
  const [content] = await loadContents(db, key.workspaceId, { ids: [res.target.contentId] })
  return { target: v1Target(content!.targets.find(t => t.id === id)!) }
})
