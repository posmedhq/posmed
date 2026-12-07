// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadContents, loadTargetEvents } from '../../publishing/views'

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [content] = await loadContents(db, ctx.workspace.id, { ids: [id] })
  if (!content) throw apiError(404, 'not_found')
  return { content, events: await loadTargetEvents(db, ctx.workspace.id, id) }
})
