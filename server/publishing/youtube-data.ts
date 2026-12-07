// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// What YouTube's developer policies ask of the data we get from the API: delete it once access is revoked, and don't
// keep it longer than 30 days without refreshing it. Video statistics are refreshed in stats.ts, this file handles
// the rest.
import { and, asc, eq, inArray, lt } from 'drizzle-orm'
import { channels, channelTokens, targets } from '../db/schema'
import type { Db } from '../db/types'
import type { YouTubeChannel } from '../platforms/google'

const DAY = 86_400_000
// Well inside the 30-day limit, so a few failed runs in a row still refresh in time.
const REFRESH_AFTER = 20 * DAY
const PER_RUN = 20

// Before a YouTube channel is deleted from Posmed: the posts keep their own title, caption, and schedule (those come
// from the user), but the video ID, link, and statistics that came from YouTube go. The targets row itself stays as
// history, with the channel set to null by the foreign key.
export async function forgetYouTubeData(db: Db, channelId: string): Promise<void> {
  await db.update(targets)
    .set({ platformPostId: null, platformPostUrl: null, statsJson: null, statsAt: null })
    .where(and(eq(targets.channelId, channelId), eq(targets.platform, 'youtube')))
}

export interface ChannelRefreshDeps {
  now: number
  token: (channel: typeof channels.$inferSelect) => Promise<string>
  fetchChannels: (accessToken: string) => Promise<YouTubeChannel[]>
}

// Name, handle, and avatar of each connected YouTube channel, refreshed from channels.list (1 quota unit) once they
// are 20 days old.
export async function refreshYouTubeChannels(db: Db, deps: ChannelRefreshDeps): Promise<{ updated: number, failed: number }> {
  const rows = await db.select().from(channels)
    .where(and(eq(channels.platform, 'youtube'), eq(channels.status, 'active'), lt(channels.updatedAt, deps.now - REFRESH_AFTER)))
    .orderBy(asc(channels.updatedAt))
    .limit(PER_RUN)
  let updated = 0
  let failed = 0
  for (const channel of rows) {
    try {
      const found = (await deps.fetchChannels(await deps.token(channel))).find(c => c.id === channel.externalId)
      // The account no longer owns this channel: keep the row (posting will fail and ask for a reconnect), but don't
      // try again every hour.
      await db.update(channels)
        .set(found ? { displayName: found.title, handle: found.handle, avatarUrl: found.avatarUrl, updatedAt: deps.now } : { updatedAt: deps.now })
        .where(eq(channels.id, channel.id))
      if (found) updated++
    }
    catch (err) {
      failed++
      console.error('[posmed] channel YouTube gagal diperbarui', channel.id, err instanceof Error ? err.message : err)
    }
  }
  return { updated, failed }
}

// Access revoked on Google's side shows up as a refresh token Google rejects, which marks the channel
// reauth_required. A channel that nothing publishes to wouldn't refresh for weeks, so once a day each active channel
// whose access token has been expired for a while gets refreshed. That costs no YouTube quota.
export async function checkYouTubeAccess(db: Db, deps: Pick<ChannelRefreshDeps, 'now' | 'token'>): Promise<{ checked: number }> {
  const rows = await db.select({ channel: channels }).from(channels)
    .innerJoin(channelTokens, eq(channelTokens.channelId, channels.id))
    .where(and(eq(channels.platform, 'youtube'), eq(channels.status, 'active'), lt(channelTokens.expiresAt, deps.now - DAY)))
    .limit(PER_RUN * 5)
  for (const { channel } of rows) {
    // A rejected refresh marks the channel itself, nothing else to do here.
    await deps.token(channel).catch(() => {})
  }
  return { checked: rows.length }
}

// Revoked access means the YouTube data has to go within 7 days. A channel still waiting for a reconnect after 5 days
// (the daily check above adds at most one) is removed with its YouTube data. Reconnecting adds it again.
const REMOVE_AFTER = 5 * DAY
export async function removeRevokedYouTube(db: Db, now: number): Promise<{ removed: number }> {
  const rows = await db.select({ id: channels.id }).from(channels)
    .where(and(eq(channels.platform, 'youtube'), eq(channels.status, 'reauth_required'), lt(channels.updatedAt, now - REMOVE_AFTER)))
    .limit(PER_RUN * 5)
  for (const r of rows) await forgetYouTubeData(db, r.id)
  if (rows.length) await db.delete(channels).where(inArray(channels.id, rows.map(r => r.id)))
  return { removed: rows.length }
}
