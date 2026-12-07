// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { contents, targets } from '../../../db/schema'
import { scheduleAllDrafts } from '../../../publishing/targets'
import { applyTiktokChoice } from '../../../publishing/tiktok-choice'

// Schedule every draft of one video. If there's a TikTok draft with Direct Post, privacy must already be saved
// or sent in the body. Failed drafts (time passed, missing text) are returned per target, the rest go ahead.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [content] = await db.select().from(contents).where(and(eq(contents.id, id), eq(contents.workspaceId, ctx.workspace.id))).limit(1)
  if (!content) throw apiError(404, 'not_found')
  const [tiktokDraft] = await db.select({ id: targets.id }).from(targets)
    .where(and(eq(targets.contentId, id), eq(targets.status, 'draft'), eq(targets.platform, 'tiktok'))).limit(1)
  if (tiktokDraft && await tiktokDirect(event, ctx.workspace.id)) {
    const body = await readBody<{ tiktok?: unknown }>(event).catch(() => null) ?? {}
    const problem = await applyTiktokChoice(db, content, body.tiktok)
    if (problem) throw apiError(422, 'invalid_input', { fields: { [problem.field]: problem.code } })
  }
  return await scheduleAllDrafts(db, ctx.workspace.id, id, ctx.user.id)
})
