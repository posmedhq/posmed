// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { planLimits, users, workspaces } from '../db/schema'

// Outgoing webhooks and calendar feeds only for plans that allow them (plan_limits.webhook_enabled). Always allowed
// on CE.
export async function requireWebhookPlan(event: H3Event, workspaceId: string) {
  const [row] = await getDb(event).select({ enabled: planLimits.webhookEnabled }).from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!row?.enabled) throw apiError(403, 'webhooks_not_in_plan')
}
