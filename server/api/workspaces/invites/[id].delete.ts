// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { workspaceInvites } from '../../../db/schema'

// Cancels an unused invite. Its link stops working immediately.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const id = getRouterParam(event, 'id') ?? ''
  const result = await getDb(event).delete(workspaceInvites)
    .where(and(eq(workspaceInvites.id, id), eq(workspaceInvites.workspaceId, ctx.workspace.id), isNull(workspaceInvites.acceptedAt)))
  if (!changes(result)) throw apiError(404, 'not_found')
  return { ok: true }
})
