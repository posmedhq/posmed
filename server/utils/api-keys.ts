// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, isNull } from 'drizzle-orm'
import { apiKeys, planLimits, users, workspaceMembers, workspaces } from '../db/schema'
import { randomToken, sha256Hex } from './secrets'

export const API_KEY_PREFIX = 'pm_'

export async function generateApiKey(): Promise<{ key: string, prefix: string, hash: string }> {
  const key = `${API_KEY_PREFIX}${randomToken(32)}`
  return { key, prefix: key.slice(0, 11), hash: await sha256Hex(key) }
}

export interface ApiKeyContext {
  keyId: string
  workspaceId: string
  // Key owner, recorded as the creator of content and uploads.
  userId: string
  brandId: string | null
  // For Riwayat sistem, so it's clear which key sent it.
  keyName: string
  keyPrefix: string
}

// Reads Authorization: Bearer pm_…. Returns null when the header is missing, and rejects keys that are wrong,
// revoked, or belong to a plan without API access.
export async function apiKeyFromRequest(event: H3Event): Promise<ApiKeyContext | null> {
  const header = getRequestHeader(event, 'authorization') ?? ''
  const match = /^Bearer\s+(\S+)$/i.exec(header)
  if (!match) return null
  const key = match[1]!
  if (!key.startsWith(API_KEY_PREFIX) || key.length > 100) throw apiError(401, 'invalid_api_key')
  const db = getDb(event)
  const [row] = await db.select({ key: apiKeys, apiEnabled: planLimits.apiEnabled, ownerUserId: workspaces.ownerUserId, creatorRole: workspaceMembers.role })
    .from(apiKeys)
    .innerJoin(workspaces, eq(workspaces.id, apiKeys.workspaceId))
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, apiKeys.workspaceId), eq(workspaceMembers.userId, apiKeys.createdBy)))
    .where(and(
      eq(apiKeys.keyHash, await sha256Hex(key)),
      isNull(apiKeys.revokedAt),
      isNull(workspaces.suspendedAt),
      isNull(users.suspendedAt),
    )).limit(1)
  // A key only works while whoever created it is still an owner of the workspace. Removing them from the team, or
  // demoting them, switches their keys off even if revoking them was missed.
  if (!row || (row.key.createdBy && row.creatorRole !== 'owner')) throw apiError(401, 'invalid_api_key')
  if (!row.apiEnabled) throw apiError(403, 'api_not_in_plan')
  const now = Date.now()
  // Last-used time only needs updating once a minute, so we don't write to the database on every request.
  if (!row.key.lastUsedAt || now - row.key.lastUsedAt > 60_000) {
    await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.key.id))
  }
  return { keyId: row.key.id, workspaceId: row.key.workspaceId, userId: row.key.createdBy ?? row.ownerUserId, brandId: row.key.brandId, keyName: row.key.name, keyPrefix: row.key.prefix }
}
