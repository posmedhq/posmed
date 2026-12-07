// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { channels } from '../db/schema'
import { fakeAdapter } from './fake'
import { youtubeAdapter } from './youtube'
import { FACEBOOK_REELS_LIMIT, facebookAdapter } from './facebook'
import { facebookNextSlot, tiktokInboxNextSlot } from './limits'
import { tiktokAdapter, tiktokInboxPost } from './tiktok'
import type { ManualChecker } from './manual'
import { instagramAdapter } from './instagram'
import { addYouTubeUnits, markYouTubeExhausted, nextPacificReset, reserveYouTubeUpload, YOUTUBE_DEFAULT_DAILY_UPLOADS } from './quota'
import { PublishError, type PublishAdapter, type TargetRow } from './types'

// Adapter per platform. While POSMED_FAKE_PUBLISH=1, every platform uses the fake adapter so the scheduling
// engine can be tested without contacting any platform. Platforms without an adapter return null, and their
// targets fail with adapter_unavailable.
// YouTube upload allowance per project per day. Defaults to 100 videos.insert, can be raised via env if Google
// approves a quota increase.
export function youtubeDailyLimit(event: H3Event): number {
  return Number(readEnv(event, 'POSMED_YOUTUBE_DAILY_UPLOADS')) || YOUTUBE_DEFAULT_DAILY_UPLOADS
}

export function adapterResolver(event: H3Event): (platform: TargetRow['platform']) => PublishAdapter | null {
  if (readEnv(event, 'POSMED_FAKE_PUBLISH') === '1') return () => fakeAdapter
  const db = getDb(event)
  const dailyUploads = youtubeDailyLimit(event)
  // Files are read from the storage they were written to (their storage_ref), not whatever the workspace uses now.
  const contentStorage = async (workspaceId: string, storageRef: string | null) => {
    const storage = await storageAt(event, workspaceId, storageRef)
    if (!storage) throw new PublishError('storage_missing', 'Penyimpanan video tidak bisa dibuka. Mungkin sudah diganti atau dihapus.', true)
    return storage
  }
  const youtube = youtubeAdapter({
    async accessToken({ channel }) {
      try {
        return await youtubeAccessToken(event, channel)
      }
      catch (err) {
        if ((err as { data?: { code?: string } }).data?.code === 'channel_reauth_required') {
          throw new PublishError('channel_reauth_required', 'Akun YouTube perlu dihubungkan ulang.', true)
        }
        throw err
      }
    },
    storage: contentStorage,
    quota: {
      async project(workspaceId) {
        return (await loadCredential(event, workspaceId, 'google'))?.clientId ?? 'default'
      },
      reserve: (project, now) => reserveYouTubeUpload(db, project, dailyUploads, now),
      exhausted: (project, now) => markYouTubeExhausted(db, project, now),
      addUnits: (project, units, now) => addYouTubeUnits(db, project, units, now),
      resetAt: nextPacificReset,
    },
  })
  const reauth = (err: unknown): never => {
    if ((err as { data?: { code?: string } }).data?.code === 'channel_reauth_required') {
      throw new PublishError('channel_reauth_required', 'Akun perlu dihubungkan ulang.', true)
    }
    throw err
  }
  const facebook = facebookAdapter({
    pageToken: ({ channel }) => metaChannelToken(event, channel).catch(reauth),
    storage: contentStorage,
    nextSlot: ({ channel, target, now }) => facebookNextSlot(db, channel.id, target.id, FACEBOOK_REELS_LIMIT, now),
  })
  const instagram = instagramAdapter({
    token: ({ channel }) => metaChannelToken(event, channel).catch(reauth),
    signedUrl: key => signedMediaUrl(event, key, 6 * 60 * 60),
    storage: contentStorage,
  })
  const tiktok = tiktokAdapter({
    token: ({ channel }) => tiktokAccessToken(event, channel).catch(reauth),
    storage: contentStorage,
    mode: async ({ target }) => tiktokMode(await loadCredential(event, target.workspaceId, 'tiktok')),
    inboxNextSlot: ({ channel, target, now }) => tiktokInboxNextSlot(db, channel.id, target.id, now),
    // A day is plenty: TikTok downloads right after init.
    pullUrl: ({ content }) => signedVideoUrl(event, content.id, 24 * 60 * 60),
  })
  const byPlatform: Partial<Record<TargetRow['platform'], PublishAdapter>> = { youtube, facebook, instagram, tiktok }
  return platform => byPlatform[platform] ?? null
}

// Asks TikTok whether an inbox delivery has been posted. Nothing is checked while the fake adapter is on.
export function manualChecker(event: H3Event): ManualChecker | undefined {
  if (readEnv(event, 'POSMED_FAKE_PUBLISH') === '1') return undefined
  const db = getDb(event)
  return async (target, publishId, username) => {
    if (target.platform !== 'tiktok' || !target.channelId) return null
    const [channel] = await db.select().from(channels).where(eq(channels.id, target.channelId)).limit(1)
    if (!channel || channel.status !== 'active') return null
    return tiktokInboxPost(await tiktokAccessToken(event, channel), publishId, username)
  }
}
