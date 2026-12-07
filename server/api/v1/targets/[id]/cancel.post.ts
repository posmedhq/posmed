// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { cancelTarget } from '../../../../publishing/targets'
import { loadContents } from '../../../../publishing/views'

// Cancels one unpublished target. Other targets in the same post keep going.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  await assertTargetForKey(db, key, id)
  const res = await cancelTarget(db, key.workspaceId, id, key.userId)
  if (!res.ok) throw apiError(res.status, res.code)
  const [content] = await loadContents(db, key.workspaceId, { ids: [res.target.contentId] })
  return { target: v1Target(content!.targets.find(t => t.id === id)!) }
})
