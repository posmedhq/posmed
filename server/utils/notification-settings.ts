// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { workspaceIntegrations } from '../db/schema'
import { parseTelegramConfig } from '../notifications/telegram'

// The workspace's Telegram integration row and its dashboard view, without the token.
export async function loadTelegramRow(event: H3Event, workspaceId: string) {
  const [row] = await getDb(event).select().from(workspaceIntegrations)
    .where(and(eq(workspaceIntegrations.workspaceId, workspaceId), eq(workspaceIntegrations.kind, 'telegram'))).limit(1)
  return row ?? null
}

export function telegramView(row: typeof workspaceIntegrations.$inferSelect | null) {
  const config = parseTelegramConfig(row?.configJson)
  return {
    ...config,
    hasToken: !!row?.secretEnc,
    status: row?.status ?? 'untested',
    lastError: row?.lastError ?? null,
    verifiedAt: row?.verifiedAt ?? null,
  }
}
