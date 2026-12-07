// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { webhookDeliveries, webhooks } from '../../../db/schema'

// Deletes a webhook and its delivery history. The history is deleted explicitly, because libSQL in Docker doesn't
// run ON DELETE CASCADE the way D1 does.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const [hook] = await db.select({ id: webhooks.id }).from(webhooks)
    .where(and(eq(webhooks.id, getRouterParam(event, 'id') ?? ''), eq(webhooks.workspaceId, ctx.workspace.id))).limit(1)
  if (!hook) throw apiError(404, 'not_found')
  await db.delete(webhookDeliveries).where(eq(webhookDeliveries.webhookId, hook.id))
  await db.delete(webhooks).where(eq(webhooks.id, hook.id))
  return { ok: true }
})
