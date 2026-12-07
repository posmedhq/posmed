// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { webhookDeliveries, webhooks } from '../../../db/schema'
import { buildPayload, sendDelivery } from '../../../webhooks/deliver'

// Test send: a ping event is sent once right away, with no retries, and the result is returned.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const [hook] = await db.select().from(webhooks)
    .where(and(eq(webhooks.id, getRouterParam(event, 'id') ?? ''), eq(webhooks.workspaceId, ctx.workspace.id))).limit(1)
  if (!hook) throw apiError(404, 'not_found')
  const now = Date.now()
  const id = ulid(now)
  const delivery = {
    id, webhookId: hook.id, workspaceId: hook.workspaceId, notificationId: null, event: 'ping',
    payloadJson: JSON.stringify(buildPayload(id, 'ping', now, { webhook_id: hook.id, workspace: ctx.workspace.name })),
    status: 'pending' as const, attempts: 0, nextAttemptAt: now, responseStatus: null, error: null, createdAt: now, sentAt: null,
  }
  await db.insert(webhookDeliveries).values(delivery)
  // Test deliveries go out only once: attempts is treated as already at the limit so it never gets requeued.
  const res = await sendDelivery(db, { ...delivery, attempts: 3 }, hook, { encryptionKey: encryptionKey(event), now, allowPrivate: readEnv(event, 'POSMED_WEBHOOK_ALLOW_PRIVATE') === '1' })
  return { ok: res.ok, status: res.status, error: res.error }
})
