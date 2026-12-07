// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { planLimits, users, workspaces } from '../../db/schema'
import { youtubeDailyLimit } from '../../publishing/adapters'
import { youtubeUsage } from '../../publishing/quota'

// Plan limits of the workspace owner (null means unlimited) and today's YouTube upload quota. The YouTube quota
// is counted per Google project and refills at midnight Pacific time.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const [row] = await db.select({ plan: planLimits }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, key.workspaceId)).limit(1)
  const p = row?.plan
  const google = await loadCredential(event, key.workspaceId, 'google')
  const yt = google ? await youtubeUsage(db, google.clientId, Date.now()) : null
  return {
    plan: p?.plan ?? null,
    limits: {
      posts_per_month: p?.postsPerMonth ?? null,
      posts_per_day: p?.postsPerDay ?? null,
      max_brands: p?.maxBrands ?? null,
      max_channels: p?.maxChannels ?? null,
      max_video_mb: p?.maxVideoMb ?? null,
      storage_mb: p?.storageMb ?? null,
      retention_days: p?.retentionDays ?? null,
      schedule_horizon_days: await scheduleHorizonDays(event, key.workspaceId),
    },
    youtube: yt
      ? { uploads_today: yt.uploads, daily_limit: youtubeDailyLimit(event), exhausted: yt.exhausted, resets_at: iso(yt.resetAt) }
      : null,
  }
})
