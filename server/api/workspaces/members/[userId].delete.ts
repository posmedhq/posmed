// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { apiKeys, calendarFeeds, workspaceMembers } from '../../../db/schema'

// Removes a member. The workspace owner (its creator) can't be removed, other owners can remove anyone,
// and editors can only remove themselves.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const userId = getRouterParam(event, 'userId') ?? ''
  if (userId === ctx.workspace.ownerUserId) throw apiError(403, 'cannot_remove_owner')
  if (userId !== ctx.user.id && ctx.workspace.role !== 'owner') throw apiError(403, 'forbidden')
  const db = getDb(event)
  const result = await db.delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, userId)))
  if (!changes(result)) throw apiError(404, 'not_found')
  // Their API keys and calendar feeds go with them, otherwise a removed member keeps reading or posting.
  const now = Date.now()
  await db.update(apiKeys).set({ revokedAt: now })
    .where(and(eq(apiKeys.workspaceId, ctx.workspace.id), eq(apiKeys.createdBy, userId), isNull(apiKeys.revokedAt)))
  await db.update(calendarFeeds).set({ revokedAt: now })
    .where(and(eq(calendarFeeds.workspaceId, ctx.workspace.id), eq(calendarFeeds.createdBy, userId), isNull(calendarFeeds.revokedAt)))
  return { ok: true, left: userId === ctx.user.id }
})
