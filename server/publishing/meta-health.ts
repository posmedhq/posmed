// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, inArray } from 'drizzle-orm'
import { channels, channelTokens, platformCredentials } from '../db/schema'
import type { Db } from '../db/types'
import { decryptSecret } from '../utils/secrets'
import { inspectMetaToken, MetaError, type FetchLike } from '../platforms/meta'
import { markChannelReauth } from '../notifications/reauth'

// Checks Facebook and Instagram tokens once a week via debug_token. Page tokens don't expire, but they can
// die when the user changes their password, revokes app permissions or loses access to the Page. Without this
// check we'd only find out when a schedule fails. User tokens (Instagram without a Page) also last about
// 60 days, with 90 days of data access.

const WEEK_MS = 7 * 24 * 60 * 60_000
// At most this many accounts per run, so one tick doesn't take too long.
const PER_RUN = 20

export interface MetaHealthResult { checked: number, reauth: number, failed: number }

// appFor gives the Meta app for a workspace when it may come from somewhere other than the table (an app from env).
// Without it the workspace's own saved app is used.
export type MetaAppResolver = (workspaceId: string, platform: 'facebook' | 'instagram') => Promise<{ appId: string, appSecret: string } | null>

export async function checkMetaTokens(db: Db, opts: { now: number, encryptionKey: string, fetchImpl?: FetchLike, appFor?: MetaAppResolver }): Promise<MetaHealthResult> {
  const result: MetaHealthResult = { checked: 0, reauth: 0, failed: 0 }
  const rows = await db.select({ channel: channels, token: channelTokens }).from(channels)
    .innerJoin(channelTokens, eq(channelTokens.channelId, channels.id))
    .where(and(inArray(channels.platform, ['facebook', 'instagram']), eq(channels.status, 'active')))
  const due = rows.filter(r => (parseExtra(r.token.extraJson).checkedAt ?? 0) <= opts.now - WEEK_MS).slice(0, PER_RUN)

  for (const { channel, token } of due) {
    const extra = parseExtra(token.extraJson)
    const platform = channel.platform as 'facebook' | 'instagram'
    try {
      const app = opts.appFor ? await opts.appFor(channel.workspaceId, platform) : await savedApp(db, channel.workspaceId, platform, opts.encryptionKey)
      if (!app) continue
      const accessToken = await decryptSecret(token.accessTokenEnc, opts.encryptionKey)
      const grant = await inspectMetaToken({ appId: app.appId, appSecret: app.appSecret, token: accessToken }, opts.fetchImpl)
      result.checked++
      const expired = (grant.expiresAt !== null && grant.expiresAt <= opts.now) || (grant.dataAccessExpiresAt !== null && grant.dataAccessExpiresAt <= opts.now)
      const needed = channel.platform === 'instagram' ? 'instagram_content_publish' : 'pages_manage_posts'
      if (expired || !grant.scopes.includes(needed)) {
        if (await markChannelReauth(db, channel.id, expired ? 'Token Meta sudah kedaluwarsa.' : `Izin ${needed} sudah dicabut.`, opts.now)) result.reauth++
        continue
      }
      await db.update(channelTokens).set({ extraJson: JSON.stringify({ ...extra, checkedAt: opts.now, dataAccessExpiresAt: grant.dataAccessExpiresAt }) })
        .where(eq(channelTokens.channelId, channel.id))
    }
    catch (err) {
      if (err instanceof MetaError && err.reauth) {
        result.checked++
        if (await markChannelReauth(db, channel.id, err.message, opts.now)) result.reauth++
      }
      // Network trouble or Meta having issues: try again next hour.
      else result.failed++
    }
  }
  return result
}

function parseExtra(json: string | null): Record<string, unknown> & { checkedAt?: number } {
  if (!json) return {}
  try {
    return JSON.parse(json) as Record<string, unknown> & { checkedAt?: number }
  }
  catch {
    return {}
  }
}

async function savedApp(db: Db, workspaceId: string, platform: 'facebook' | 'instagram', key: string) {
  const [cred] = await db.select().from(platformCredentials)
    .where(and(eq(platformCredentials.workspaceId, workspaceId), eq(platformCredentials.platform, platform))).limit(1)
  return cred ? { appId: cred.clientId, appSecret: await decryptSecret(cred.clientSecretEnc, key) } : null
}
