// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq, sql } from 'drizzle-orm'
import { webhooks, WEBHOOK_EVENTS } from '../../db/schema'
import { generateWebhookSecret, webhookUrlProblem } from '../../webhooks/deliver'

const MAX_WEBHOOKS = 10

// Adds a webhook. The secret for checking signatures is returned only here, once.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  await requireWebhookPlan(event, ctx.workspace.id)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const url = typeof body.url === 'string' ? body.url.trim() : ''
  const events = Array.isArray(body.events) ? [...new Set(body.events.map(String))].filter(e => (WEBHOOK_EVENTS as readonly string[]).includes(e)) : []
  const fields: Record<string, string> = {}
  const problem = url ? webhookUrlProblem(url, readEnv(event, 'POSMED_WEBHOOK_ALLOW_PRIVATE') === '1') : 'required'
  if (problem) fields.url = problem
  else if (url.length > 500) fields.url = 'too_long'
  if (!events.length) fields.events = 'required'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(webhooks).where(eq(webhooks.workspaceId, ctx.workspace.id)) as [{ n: number }]
  if (n >= MAX_WEBHOOKS) throw apiError(409, 'webhook_limit')

  const secret = generateWebhookSecret()
  const now = Date.now()
  const id = ulid(now)
  await db.insert(webhooks).values({
    id, workspaceId: ctx.workspace.id, url, secretEnc: await encryptSecret(secret, encryptionKey(event)),
    eventsJson: JSON.stringify(events), createdBy: ctx.user.id, createdAt: now, updatedAt: now,
  })
  return { id, secret }
})
