// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { webhooks, WEBHOOK_EVENTS } from '../../../db/schema'

// Changes which events are sent, or pauses and reactivates the webhook (status active or disabled).
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const set: Partial<typeof webhooks.$inferInsert> = { updatedAt: Date.now() }
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'disabled') throw apiError(422, 'invalid_input', { fields: { status: 'invalid' } })
    set.status = body.status
  }
  if (body.events !== undefined) {
    const events = Array.isArray(body.events) ? [...new Set(body.events.map(String))].filter(e => (WEBHOOK_EVENTS as readonly string[]).includes(e)) : []
    if (!events.length) throw apiError(422, 'invalid_input', { fields: { events: 'required' } })
    set.eventsJson = JSON.stringify(events)
  }
  const res = await getDb(event).update(webhooks).set(set)
    .where(and(eq(webhooks.id, getRouterParam(event, 'id') ?? ''), eq(webhooks.workspaceId, ctx.workspace.id))).returning({ id: webhooks.id })
  if (!res.length) throw apiError(404, 'not_found')
  return { ok: true }
})
