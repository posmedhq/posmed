// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { apiKeys } from '../../db/schema'

// Revokes an API key. The next request with this key is rejected immediately.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const res = await getDb(event).update(apiKeys).set({ revokedAt: Date.now() })
    .where(and(eq(apiKeys.id, getRouterParam(event, 'id') ?? ''), eq(apiKeys.workspaceId, ctx.workspace.id), isNull(apiKeys.revokedAt))).returning({ id: apiKeys.id })
  if (!res.length) throw apiError(404, 'not_found')
  return { ok: true }
})
