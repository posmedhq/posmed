// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { contents, targets } from '../../../db/schema'
import { scheduleDraft } from '../../../publishing/targets'
import { applyTiktokChoice } from '../../../publishing/tiktok-choice'

// Schedules a draft. A TikTok target with Direct Post needs a user-chosen privacy, for example a draft from the
// API that didn't include it. Privacy and interaction permissions can be sent in the body and are saved to the
// content.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [target] = await db.select().from(targets).where(and(eq(targets.id, id), eq(targets.workspaceId, ctx.workspace.id))).limit(1)
  if (target?.platform === 'tiktok' && await tiktokDirect(event, ctx.workspace.id)) {
    const [content] = await db.select().from(contents).where(eq(contents.id, target.contentId)).limit(1)
    const body = await readBody<{ tiktok?: unknown }>(event).catch(() => null) ?? {}
    const problem = await applyTiktokChoice(db, content, body.tiktok)
    if (problem) throw apiError(422, 'invalid_input', { fields: { [problem.field]: problem.code } })
  }
  const res = await scheduleDraft(db, ctx.workspace.id, id, ctx.user.id)
  if (!res.ok) throw apiError(res.status, res.code, res.fields ? { fields: res.fields } : {})
  return { target: { id: res.target.id, status: res.target.status, scheduledAt: res.target.scheduledAt } }
})
