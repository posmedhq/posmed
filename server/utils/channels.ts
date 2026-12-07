// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, count, eq } from 'drizzle-orm'
import { channels, channelTokens, planLimits, users, workspaces } from '../db/schema'
import { GoogleError, refreshGoogleToken, type GoogleTokens, type YouTubeChannel } from '../platforms/google'
import type { MetaAccount, MetaGrant, MetaUserToken } from '../platforms/meta'
import { refreshTiktokToken, TiktokError, type TiktokTokens } from '../platforms/tiktok'
import { markChannelReauth } from '../notifications/reauth'
import { isUniqueViolation } from '../db/helpers'
import type { Db } from '../db/types'

export type ChannelRow = typeof channels.$inferSelect

export function publicChannel(row: ChannelRow, reauthBy: number | null = null) {
  return { id: row.id, platform: row.platform, externalId: row.externalId, handle: row.handle, displayName: row.displayName, avatarUrl: row.avatarUrl, status: row.status, createdAt: row.createdAt, reauthBy }
}

// Thrown when a new account would go over the owner's max_channels. Reconnecting an account that's already in the
// workspace never counts as new.
export class ChannelLimitError extends Error {
  constructor() {
    super('channel_limit')
  }
}

// Social account limit from the owner's plan, across every workspace they own. NULL means unlimited, as on CE.
export async function assertChannelRoom(db: Db, workspaceId: string) {
  const [plan] = await db.select({ ownerId: workspaces.ownerUserId, max: planLimits.maxChannels }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!plan || plan.max === null) return
  const [row] = await db.select({ n: count() }).from(channels)
    .innerJoin(workspaces, eq(workspaces.id, channels.workspaceId))
    .where(eq(workspaces.ownerUserId, plan.ownerId))
  if ((row?.n ?? 0) >= plan.max) throw new ChannelLimitError()
}

// Saves accounts one by one. "taken" when none could be saved because they belong to another team, "channel_limit"
// when the plan has no room left, "connected_some" when only part of them were saved.
export async function saveEachChannel<T>(items: T[], save: (item: T) => Promise<unknown>): Promise<'connected' | 'connected_some' | 'taken' | 'channel_limit'> {
  let saved = 0
  let taken = 0
  let limited = 0
  for (const item of items) {
    try {
      await save(item)
      saved++
    }
    catch (err) {
      if (err instanceof ChannelLimitError) limited++
      else if (isUniqueViolation(err)) taken++
      else throw err
    }
  }
  if (!taken && !limited) return 'connected'
  if (saved) return 'connected_some'
  return limited ? 'channel_limit' : 'taken'
}

// Saves or updates a YouTube channel with its tokens. An existing channel gets updated, so the same flow
// serves "Hubungkan ulang". The old refresh token is kept if Google doesn't send a new one.
export async function saveYouTubeChannel(event: H3Event, opts: { workspaceId: string, userId: string, clientId: string, channel: YouTubeChannel, tokens: GoogleTokens }) {
  const db = getDb(event)
  const key = encryptionKey(event)
  const now = Date.now()
  const [existing] = await db.select().from(channels)
    .where(and(eq(channels.workspaceId, opts.workspaceId), eq(channels.platform, 'youtube'), eq(channels.externalId, opts.channel.id))).limit(1)
  if (!existing) await assertChannelRoom(db, opts.workspaceId)
  const id = existing?.id ?? ulid(now)
  const [oldToken] = existing ? await db.select().from(channelTokens).where(eq(channelTokens.channelId, id)).limit(1) : []
  const refreshTokenEnc = opts.tokens.refreshToken ? await encryptSecret(opts.tokens.refreshToken, key) : oldToken?.refreshTokenEnc ?? null
  const tokenValues = {
    accessTokenEnc: await encryptSecret(opts.tokens.accessToken, key),
    refreshTokenEnc,
    expiresAt: opts.tokens.expiresAt,
    scopes: opts.tokens.scope,
    clientId: opts.clientId,
    // Refresh token deadline from Google, only present for time-limited consent. Used for the reconnect
    // warning.
    extraJson: opts.tokens.refreshExpiresAt ? JSON.stringify({ refreshExpiresAt: opts.tokens.refreshExpiresAt }) : null,
    refreshedAt: now,
    revokedAt: null,
    lastError: null,
  }
  const channelValues = { handle: opts.channel.handle, displayName: opts.channel.title, avatarUrl: opts.channel.avatarUrl, status: 'active' as const, updatedAt: now }
  await batch(db, [
    existing
      ? db.update(channels).set(channelValues).where(eq(channels.id, id))
      : db.insert(channels).values({ id, workspaceId: opts.workspaceId, platform: 'youtube', externalId: opts.channel.id, connectedBy: opts.userId, createdAt: now, ...channelValues }),
    db.insert(channelTokens).values({ channelId: id, ...tokenValues }).onConflictDoUpdate({ target: channelTokens.channelId, set: tokenValues }),
  ])
  return id
}

// Saves Facebook Pages and Instagram accounts from one Meta login. Existing accounts get updated, so the same
// flow serves "Hubungkan ulang". Page tokens don't expire. The long-lived user token is also stored encrypted
// in extra_json, for Instagram without a Page and for the weekly debug_token check.
export async function saveMetaAccounts(event: H3Event, opts: { workspaceId: string, userId: string, appId: string, accounts: MetaAccount[], grant: MetaGrant, userToken: MetaUserToken }) {
  const db = getDb(event)
  const key = encryptionKey(event)
  const now = Date.now()
  const userTokenEnc = await encryptSecret(opts.userToken.accessToken, key)
  const ids: string[] = []
  for (const a of opts.accounts) {
    const [existing] = await db.select().from(channels)
      .where(and(eq(channels.workspaceId, opts.workspaceId), eq(channels.platform, a.platform), eq(channels.externalId, a.id))).limit(1)
    if (!existing) await assertChannelRoom(db, opts.workspaceId)
    const id = existing?.id ?? ulid(now)
    const viaUser = a.pageId === null
    const tokenValues = {
      accessTokenEnc: await encryptSecret(a.token, key),
      refreshTokenEnc: null,
      expiresAt: viaUser ? opts.userToken.expiresAt : null,
      scopes: opts.grant.scopes.join(','),
      clientId: opts.appId,
      extraJson: JSON.stringify({ pageId: a.pageId, userTokenEnc, userTokenExpiresAt: opts.userToken.expiresAt, dataAccessExpiresAt: opts.grant.dataAccessExpiresAt }),
      refreshedAt: now,
      revokedAt: null,
      lastError: null,
    }
    const channelValues = { handle: a.handle, displayName: a.name, avatarUrl: a.avatarUrl, status: 'active' as const, updatedAt: now }
    await batch(db, [
      existing
        ? db.update(channels).set(channelValues).where(eq(channels.id, id))
        : db.insert(channels).values({ id, workspaceId: opts.workspaceId, platform: a.platform, externalId: a.id, connectedBy: opts.userId, createdAt: now, ...channelValues }),
      db.insert(channelTokens).values({ channelId: id, ...tokenValues }).onConflictDoUpdate({ target: channelTokens.channelId, set: tokenValues }),
    ])
    ids.push(id)
  }
  return ids
}

// Saves or updates a TikTok account. The refresh token lasts 365 days, its expiry is stored in extra_json
// so we can remind the user before it runs out.
export async function saveTiktokChannel(event: H3Event, opts: { workspaceId: string, userId: string, clientKey: string, account: { openId: string, name: string, handle: string | null, avatarUrl: string | null }, tokens: TiktokTokens }) {
  const db = getDb(event)
  const key = encryptionKey(event)
  const now = Date.now()
  const [existing] = await db.select().from(channels)
    .where(and(eq(channels.workspaceId, opts.workspaceId), eq(channels.platform, 'tiktok'), eq(channels.externalId, opts.account.openId))).limit(1)
  if (!existing) await assertChannelRoom(db, opts.workspaceId)
  const id = existing?.id ?? ulid(now)
  const tokenValues = {
    accessTokenEnc: await encryptSecret(opts.tokens.accessToken, key),
    refreshTokenEnc: await encryptSecret(opts.tokens.refreshToken, key),
    expiresAt: opts.tokens.expiresAt,
    scopes: opts.tokens.scope,
    clientId: opts.clientKey,
    extraJson: JSON.stringify({ refreshExpiresAt: opts.tokens.refreshExpiresAt }),
    refreshedAt: now,
    revokedAt: null,
    lastError: null,
  }
  const channelValues = { handle: opts.account.handle, displayName: opts.account.name, avatarUrl: opts.account.avatarUrl, status: 'active' as const, updatedAt: now }
  await batch(db, [
    existing
      ? db.update(channels).set(channelValues).where(eq(channels.id, id))
      : db.insert(channels).values({ id, workspaceId: opts.workspaceId, platform: 'tiktok', externalId: opts.account.openId, connectedBy: opts.userId, createdAt: now, ...channelValues }),
    db.insert(channelTokens).values({ channelId: id, ...tokenValues }).onConflictDoUpdate({ target: channelTokens.channelId, set: tokenValues }),
  ])
  return id
}

// TikTok access token (valid 24 hours), refreshed automatically when less than 5 minutes remain. TikTok may
// send a new refresh token, so the new one is always saved.
export async function tiktokAccessToken(event: H3Event, channel: ChannelRow): Promise<string> {
  const db = getDb(event)
  const key = encryptionKey(event)
  const [token] = await db.select().from(channelTokens).where(eq(channelTokens.channelId, channel.id)).limit(1)
  if (!token || channel.status === 'reauth_required') throw apiError(409, 'channel_reauth_required')
  if (token.expiresAt && token.expiresAt - Date.now() > 5 * 60 * 1000) return decryptSecret(token.accessTokenEnc, key)
  if (!token.refreshTokenEnc) throw apiError(409, 'channel_reauth_required')

  const cred = await loadCredential(event, channel.workspaceId, 'tiktok')
  if (!cred || (token.clientId && cred.clientId !== token.clientId)) {
    await markReauth(event, channel.id, 'App TikTok berubah sejak akun ini dihubungkan.')
    throw apiError(409, 'channel_reauth_required')
  }
  try {
    const fresh = await refreshTiktokToken({ clientKey: cred.clientId, clientSecret: await credentialSecret(event, cred), refreshToken: await decryptSecret(token.refreshTokenEnc, key) })
    await db.update(channelTokens).set({
      accessTokenEnc: await encryptSecret(fresh.accessToken, key),
      ...(fresh.refreshToken ? { refreshTokenEnc: await encryptSecret(fresh.refreshToken, key), extraJson: JSON.stringify({ refreshExpiresAt: fresh.refreshExpiresAt }) } : {}),
      expiresAt: fresh.expiresAt,
      refreshedAt: Date.now(),
      lastError: null,
    }).where(eq(channelTokens.channelId, channel.id))
    return fresh.accessToken
  }
  catch (err) {
    if (err instanceof TiktokError && err.reauth) {
      await markReauth(event, channel.id, err.message)
      throw apiError(409, 'channel_reauth_required')
    }
    throw err
  }
}

// A still-valid YouTube access token, refreshed automatically when less than 5 minutes remain.
// If Google rejects the refresh token, the channel is marked reauth_required so the user is asked to reconnect.
export async function youtubeAccessToken(event: H3Event, channel: ChannelRow): Promise<string> {
  const db = getDb(event)
  const key = encryptionKey(event)
  const [token] = await db.select().from(channelTokens).where(eq(channelTokens.channelId, channel.id)).limit(1)
  if (!token) throw apiError(409, 'channel_reauth_required')
  if (token.expiresAt && token.expiresAt - Date.now() > 5 * 60 * 1000) return decryptSecret(token.accessTokenEnc, key)
  if (!token.refreshTokenEnc) throw apiError(409, 'channel_reauth_required')

  const cred = await loadCredential(event, channel.workspaceId, 'google')
  if (!cred || (token.clientId && cred.clientId !== token.clientId)) {
    await markReauth(event, channel.id, 'App Google berubah sejak akun ini dihubungkan.')
    throw apiError(409, 'channel_reauth_required')
  }
  try {
    const fresh = await refreshGoogleToken({ clientId: cred.clientId, clientSecret: await credentialSecret(event, cred), refreshToken: await decryptSecret(token.refreshTokenEnc, key) })
    await db.update(channelTokens).set({ accessTokenEnc: await encryptSecret(fresh.accessToken, key), expiresAt: fresh.expiresAt, refreshedAt: Date.now(), lastError: null })
      .where(eq(channelTokens.channelId, channel.id))
    return fresh.accessToken
  }
  catch (err) {
    if (err instanceof GoogleError && (err.code === 'invalid_grant' || err.code === 'invalid_client')) {
      await markReauth(event, channel.id, err.message)
      throw apiError(409, 'channel_reauth_required')
    }
    throw err
  }
}

// Publish token for a Meta account (Page token, or user token for Instagram without a Page). Page tokens don't
// expire, but they can be revoked, and we only find out when we use them.
export async function metaChannelToken(event: H3Event, channel: ChannelRow): Promise<string> {
  const [token] = await getDb(event).select().from(channelTokens).where(eq(channelTokens.channelId, channel.id)).limit(1)
  if (!token || channel.status === 'reauth_required') throw apiError(409, 'channel_reauth_required')
  if (token.expiresAt && token.expiresAt <= Date.now()) {
    await markReauth(event, channel.id, 'Token Meta sudah kedaluwarsa.')
    throw apiError(409, 'channel_reauth_required')
  }
  return decryptSecret(token.accessTokenEnc, encryptionKey(event))
}

function markReauth(event: H3Event, channelId: string, reason: string) {
  return markChannelReauth(getDb(event), channelId, reason)
}
