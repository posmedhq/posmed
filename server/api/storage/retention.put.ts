// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { storageConfigs } from '../../db/schema'
import { RETENTION_CHOICES } from '../../publishing/retention'

// How long videos are kept after all their schedules finish. days null means never delete automatically.
// Separate from saving storage settings, so the "Tes tulis-baca" status doesn't get reset.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const days = body.days === null ? null : Number(body.days)
  if (days !== null && !(RETENTION_CHOICES as readonly number[]).includes(days)) throw apiError(422, 'invalid_input', { fields: { days: 'invalid' } })
  const db = getDb(event)
  const existing = await loadStorageRow(event, ctx.workspace.id)
  if (!existing) throw apiError(409, 'storage_not_configured')
  await db.update(storageConfigs).set({ retentionDays: days, updatedAt: Date.now() }).where(eq(storageConfigs.workspaceId, ctx.workspace.id))
  return { retentionDays: days }
})
