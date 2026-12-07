// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, inArray, isNull } from 'drizzle-orm'
import { notificationReads, notifications } from '../../db/schema'

// Marks notifications as read for this user. { ids: [...] } for some, { all: true } for all.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const body = await readBody<{ ids?: unknown, all?: unknown }>(event).catch(() => null) ?? {}
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : []
  if (!ids.length && body.all !== true) throw apiError(422, 'invalid_input')

  const unread = await db.select({ id: notifications.id }).from(notifications)
    .leftJoin(notificationReads, and(eq(notificationReads.notificationId, notifications.id), eq(notificationReads.userId, ctx.user.id)))
    .where(and(eq(notifications.workspaceId, ctx.workspace.id), isNull(notificationReads.userId), ...(ids.length ? [inArray(notifications.id, ids)] : [])))
  const now = Date.now()
  // Split into chunks of 50 rows to stay under D1's parameter limit.
  for (let i = 0; i < unread.length; i += 50) {
    await db.insert(notificationReads).values(unread.slice(i, i + 50).map(n => ({ notificationId: n.id, userId: ctx.user.id, readAt: now }))).onConflictDoNothing()
  }
  return { marked: unread.length }
})
