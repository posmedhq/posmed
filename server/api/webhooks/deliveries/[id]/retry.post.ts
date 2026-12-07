// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { webhookDeliveries } from '../../../../db/schema'

// Resends a failed delivery on the next tick, with the same id and payload.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const res = await getDb(event).update(webhookDeliveries).set({ status: 'pending', attempts: 0, nextAttemptAt: Date.now(), error: null })
    .where(and(eq(webhookDeliveries.id, getRouterParam(event, 'id') ?? ''), eq(webhookDeliveries.workspaceId, ctx.workspace.id), eq(webhookDeliveries.status, 'failed')))
    .returning({ id: webhookDeliveries.id })
  if (!res.length) throw apiError(404, 'not_found')
  return { ok: true }
})
