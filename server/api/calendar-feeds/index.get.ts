// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, isNull } from 'drizzle-orm'
import { brands, calendarFeeds, users } from '../../db/schema'

// Active calendar feeds in the workspace. The full address is shown only once, at creation.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const rows = await getDb(event).select({ feed: calendarFeeds, brandName: brands.name, creator: users.name }).from(calendarFeeds)
    .leftJoin(brands, eq(brands.id, calendarFeeds.brandId))
    .leftJoin(users, eq(users.id, calendarFeeds.createdBy))
    .where(and(eq(calendarFeeds.workspaceId, ctx.workspace.id), isNull(calendarFeeds.revokedAt)))
    .orderBy(desc(calendarFeeds.createdAt))
  return {
    feeds: rows.map(r => ({
      id: r.feed.id,
      name: r.feed.name,
      brandId: r.feed.brandId,
      brandName: r.brandName,
      createdBy: r.creator,
      mine: r.feed.createdBy === ctx.user.id,
      lastFetchedAt: r.feed.lastFetchedAt,
      createdAt: r.feed.createdAt,
    })),
  }
})
