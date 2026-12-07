// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Views, likes, and comments of published YouTube posts, stored on the target (stats_json) so the dashboard can show
// them without calling YouTube. Fresh posts are refreshed every hour, then every 6 hours for the first 30 days, then
// once a week. YouTube's developer policies don't allow keeping API data longer than 30 days without refreshing it,
// so old posts keep being refreshed instead of being left alone. One videos.list call covers 50 videos for 1 quota
// unit, so this barely touches the quota.
import { and, asc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { channels, targets } from '../db/schema'
import type { Db } from '../db/types'
import type { VideoStats } from '../platforms/google'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const PER_RUN = 200

export interface StatsDeps {
  now: number
  token: (channel: typeof channels.$inferSelect) => Promise<string>
  fetchStats: (accessToken: string, ids: string[]) => Promise<Map<string, VideoStats>>
}

export async function collectYouTubeStats(db: Db, deps: StatsDeps): Promise<{ updated: number, failed: number }> {
  const { now } = deps
  const rows = await db.select({ id: targets.id, videoId: targets.platformPostId, channelId: targets.channelId, publishedAt: targets.publishedAt, statsAt: targets.statsAt })
    .from(targets)
    .where(and(
      eq(targets.platform, 'youtube'),
      eq(targets.status, 'published'),
      isNotNull(targets.platformPostId),
      isNotNull(targets.channelId),
      or(isNull(targets.statsAt), lt(targets.statsAt, now - HOUR)),
    ))
    .orderBy(asc(targets.statsAt))
    .limit(PER_RUN * 2)
  const due = rows.filter(r => !r.statsAt || r.statsAt < now - refreshEvery(now - (r.publishedAt ?? now))).slice(0, PER_RUN)

  let updated = 0
  let failed = 0
  const byChannel = new Map<string, typeof due>()
  for (const r of due) byChannel.set(r.channelId!, [...(byChannel.get(r.channelId!) ?? []), r])
  for (const [channelId, list] of byChannel) {
    const [channel] = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1)
    if (!channel || channel.status !== 'active') continue
    try {
      const token = await deps.token(channel)
      for (let i = 0; i < list.length; i += 50) {
        const chunk = list.slice(i, i + 50)
        const stats = await deps.fetchStats(token, chunk.map(r => r.videoId!))
        for (const r of chunk) {
          const s = stats.get(r.videoId!)
          // A video that's gone keeps its last numbers, only the check time moves on.
          await db.update(targets).set({ ...(s ? { statsJson: JSON.stringify(s) } : {}), statsAt: now }).where(eq(targets.id, r.id))
          if (s) updated++
        }
      }
    }
    catch (err) {
      failed += list.length
      console.error('[posmed] statistik YouTube gagal dibaca', channelId, err instanceof Error ? err.message : err)
    }
  }
  return { updated, failed }
}

// Every hour for the first two days, every 6 hours until 30 days, then weekly (well inside YouTube's 30-day limit).
function refreshEvery(age: number): number {
  if (age < 2 * DAY) return HOUR
  if (age < 30 * DAY) return 6 * HOUR
  return 7 * DAY
}

export function parseStats(json: string | null): VideoStats | null {
  if (!json) return null
  try {
    const s = JSON.parse(json) as Partial<VideoStats>
    return { views: Number(s.views ?? 0), likes: Number(s.likes ?? 0), comments: Number(s.comments ?? 0) }
  }
  catch {
    return null
  }
}
