// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, isNull } from 'drizzle-orm'
import { apiKeys, brands } from '../../db/schema'

// Active API keys in the team, without the hash.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const rows = await getDb(event).select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, brandId: apiKeys.brandId, brandName: brands.name, lastUsedAt: apiKeys.lastUsedAt, createdAt: apiKeys.createdAt })
    .from(apiKeys).leftJoin(brands, eq(brands.id, apiKeys.brandId))
    .where(and(eq(apiKeys.workspaceId, ctx.workspace.id), isNull(apiKeys.revokedAt))).orderBy(desc(apiKeys.createdAt))
  return { keys: rows }
})
