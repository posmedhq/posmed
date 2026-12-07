// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { calendarFeeds } from '../../db/schema'

// Revokes a calendar feed. Subscribed calendars stop getting the schedule on their next pull.
// The feed's creator or the team owner can revoke it.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const [feed] = await db.select().from(calendarFeeds)
    .where(and(eq(calendarFeeds.id, getRouterParam(event, 'id') ?? ''), eq(calendarFeeds.workspaceId, ctx.workspace.id), isNull(calendarFeeds.revokedAt))).limit(1)
  if (!feed) throw apiError(404, 'not_found')
  if (feed.createdBy !== ctx.user.id && ctx.workspace.role !== 'owner') throw apiError(403, 'forbidden')
  await db.update(calendarFeeds).set({ revokedAt: Date.now() }).where(eq(calendarFeeds.id, feed.id))
  return { ok: true }
})
