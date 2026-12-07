// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, desc, eq, gte, like, lt, or, type SQL } from 'drizzle-orm'
import { systemLogs } from '../../db/schema'

// System history for the active workspace, newest first. Filters ?source=, ?level=, ?q= (searches code, data, and
// ref), ?before=<id> for the next page. Only as far back as the owner's plan allows, older entries stay stored.
const SOURCES = ['api', 'worker', 'platform', 'notification', 'auth'] as const
const LEVELS = ['info', 'warn', 'error'] as const

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const query = getQuery(event)
  const limit = 50
  const db = getDb(event)
  const where: SQL[] = [eq(systemLogs.workspaceId, ctx.workspace.id)]
  const since = await historyVisibleSince(db, ctx.workspace.id)
  if (since !== null) where.push(gte(systemLogs.createdAt, since))
  const source = SOURCES.find(s => s === query.source)
  const level = LEVELS.find(l => l === query.level)
  if (source) where.push(eq(systemLogs.source, source))
  if (level) where.push(eq(systemLogs.level, level))
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : ''
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`
    where.push(or(like(systemLogs.code, pattern), like(systemLogs.dataJson, pattern), like(systemLogs.refId, pattern))!)
  }
  if (typeof query.before === 'string' && query.before) where.push(lt(systemLogs.id, query.before))

  const rows = await db.select().from(systemLogs).where(and(...where)).orderBy(desc(systemLogs.id)).limit(limit + 1)
  const page = rows.slice(0, limit)
  return {
    items: page.map(r => ({ id: r.id, source: r.source, level: r.level, code: r.code, data: r.dataJson ? JSON.parse(r.dataJson) as Record<string, unknown> : {}, refType: r.refType, refId: r.refId, createdAt: r.createdAt })),
    nextCursor: rows.length > limit ? page.at(-1)!.id : null,
  }
})
