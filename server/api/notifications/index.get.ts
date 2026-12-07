// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, count, desc, eq, inArray, isNull, lt, lte, type SQL } from 'drizzle-orm'
import { notificationReads, notifications, NOTIFICATION_EVENTS } from '../../db/schema'

// Notifications for the active workspace, newest first, with this user's read state.
// ?limit=6 for the bell, ?before=<id> for the next page, filters ?event=, ?brand=, ?unread=1.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const query = getQuery(event)
  const limit = Math.min(Math.max(Number(query.limit) || 30, 1), 100)
  const read = and(eq(notificationReads.notificationId, notifications.id), eq(notificationReads.userId, ctx.user.id))

  // Future-dated notifications (YouTube videos going live via publishAt) only show up once their time comes.
  const now = Date.now()
  const where: SQL[] = [eq(notifications.workspaceId, ctx.workspace.id), lte(notifications.createdAt, now)]
  const events = String(query.event ?? '').split(',').filter(e => (NOTIFICATION_EVENTS as readonly string[]).includes(e)) as typeof NOTIFICATION_EVENTS[number][]
  if (events.length) where.push(inArray(notifications.event, events))
  if (typeof query.brand === 'string' && query.brand) where.push(eq(notifications.brandId, query.brand))
  if (query.unread === '1') where.push(isNull(notificationReads.userId))
  if (typeof query.before === 'string' && query.before) where.push(lt(notifications.id, query.before))

  const rows = await db.select({ n: notifications, readAt: notificationReads.readAt }).from(notifications)
    .leftJoin(notificationReads, read).where(and(...where)).orderBy(desc(notifications.id)).limit(limit + 1)
  const [unread] = await db.select({ n: count() }).from(notifications).leftJoin(notificationReads, read)
    .where(and(eq(notifications.workspaceId, ctx.workspace.id), lte(notifications.createdAt, now), isNull(notificationReads.userId)))

  const page = rows.slice(0, limit)
  return {
    items: page.map(({ n, readAt }) => ({
      id: n.id,
      event: n.event,
      brandId: n.brandId,
      contentId: n.contentId,
      targetId: n.targetId,
      data: JSON.parse(n.dataJson) as Record<string, unknown>,
      telegramStatus: n.telegramStatus,
      read: readAt !== null,
      createdAt: n.createdAt,
    })),
    unread: unread?.n ?? 0,
    nextCursor: rows.length > limit ? page.at(-1)!.n.id : null,
  }
})
