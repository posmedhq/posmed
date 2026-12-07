// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, gte } from 'drizzle-orm'
import { systemLogs, targets } from '../../../db/schema'

// Technical history of one target for the error detail modal: attempts, codes, messages, and the raw platform
// response. Limited to what the owner's plan shows in Riwayat sistem.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [target] = await db.select({ id: targets.id }).from(targets).where(and(eq(targets.id, id), eq(targets.workspaceId, ctx.workspace.id))).limit(1)
  if (!target) throw apiError(404, 'not_found')
  const since = await historyVisibleSince(db, ctx.workspace.id)
  const rows = await db.select({ id: systemLogs.id, level: systemLogs.level, code: systemLogs.code, dataJson: systemLogs.dataJson, createdAt: systemLogs.createdAt }).from(systemLogs)
    .where(and(eq(systemLogs.workspaceId, ctx.workspace.id), eq(systemLogs.refType, 'target'), eq(systemLogs.refId, id), ...(since === null ? [] : [gte(systemLogs.createdAt, since)])))
    .orderBy(desc(systemLogs.createdAt)).limit(50)
  return {
    logs: rows.map((r) => {
      const d = r.dataJson ? JSON.parse(r.dataJson) as Record<string, unknown> : {}
      return { id: r.id, level: r.level, code: r.code, createdAt: r.createdAt, attempt: d.attempt ?? null, errorCode: d.errorCode ?? null, error: d.error ?? d.warning ?? null, detail: typeof d.detail === 'string' ? d.detail : null }
    }),
  }
})
