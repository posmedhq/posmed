// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { desc, eq, inArray } from 'drizzle-orm'
import { webhookDeliveries, webhooks } from '../../db/schema'
import { parseEvents } from '../../webhooks/deliver'

// Workspace webhooks with the last 10 deliveries of each. The secret is never sent back.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const rows = await db.select().from(webhooks).where(eq(webhooks.workspaceId, ctx.workspace.id)).orderBy(desc(webhooks.createdAt))
  const recent = rows.length
    ? await db.select().from(webhookDeliveries).where(inArray(webhookDeliveries.webhookId, rows.map(r => r.id))).orderBy(desc(webhookDeliveries.createdAt)).limit(rows.length * 10)
    : []
  return {
    webhooks: rows.map(r => ({
      id: r.id,
      url: r.url,
      events: parseEvents(r.eventsJson),
      status: r.status,
      lastStatus: r.lastStatus,
      lastSentAt: r.lastSentAt,
      createdAt: r.createdAt,
      deliveries: recent.filter(d => d.webhookId === r.id).slice(0, 10).map(d => ({
        id: d.id, event: d.event, status: d.status, attempts: d.attempts, responseStatus: d.responseStatus, error: d.error, createdAt: d.createdAt, sentAt: d.sentAt, nextAttemptAt: d.nextAttemptAt,
      })),
    })),
  }
})
