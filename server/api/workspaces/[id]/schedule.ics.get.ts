// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { calendarFeeds, users, workspaceMembers, workspaces } from '../../../db/schema'
import { loadSchedule } from '../../../publishing/views'
import { buildCalendar, targetEvent } from '../../../calendar/ics'

const DAY = 86_400_000

// iCal feed subscribed to by Google Calendar or a phone calendar: schedule from 30 days back to 90 days ahead.
// No session, access is via the token in the query. This URL isn't versioned, since it's already saved in users'
// calendars. A wrong or revoked token gets a 404.
export default defineEventHandler(async (event) => {
  const token = String(getQuery(event).token ?? '')
  const workspaceId = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [row] = token
    ? await db.select({ feed: calendarFeeds, locale: users.locale, member: workspaceMembers.userId }).from(calendarFeeds)
        .innerJoin(workspaces, eq(workspaces.id, calendarFeeds.workspaceId))
        .leftJoin(users, eq(users.id, calendarFeeds.createdBy))
        .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, calendarFeeds.workspaceId), eq(workspaceMembers.userId, calendarFeeds.createdBy)))
        .where(and(
          eq(calendarFeeds.tokenHash, await sha256Hex(token)),
          eq(calendarFeeds.workspaceId, workspaceId),
          isNull(calendarFeeds.revokedAt),
          isNull(workspaces.suspendedAt),
          isNull(users.suspendedAt),
        )).limit(1)
    : []
  // The feed stops once its creator leaves the team.
  if (!row || !row.member) {
    setResponseStatus(event, 404)
    setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
    return 'Not found'
  }
  const now = Date.now()
  const targets = await loadSchedule(db, workspaceId, now - 30 * DAY, now + 90 * DAY, row.feed.brandId ?? undefined)
  let origin: string | null = null
  try {
    origin = publicOrigin(event)
  }
  catch {
    origin = null
  }
  const host = origin ? new URL(origin).host : 'posmed'
  const locale = row.locale === 'en' ? 'en' : 'id'
  const ics = buildCalendar({
    name: `Posmed · ${row.feed.name}`,
    now,
    events: targets.filter(t => t.status !== 'draft').map(t => targetEvent(t, { locale, origin, host })),
  })
  // Updating the last pull time every 10 minutes is enough, so we don't write to the database on every calendar pull.
  if (!row.feed.lastFetchedAt || now - row.feed.lastFetchedAt > 10 * 60_000) {
    await db.update(calendarFeeds).set({ lastFetchedAt: now }).where(eq(calendarFeeds.id, row.feed.id))
  }
  setResponseHeader(event, 'content-type', 'text/calendar; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'private, max-age=300')
  setResponseHeader(event, 'content-disposition', 'inline; filename="schedule.ics"')
  return ics
})
