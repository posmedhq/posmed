// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { updateContent, type ContentInput } from '../../publishing/contents'
import { loadContents } from '../../publishing/views'

// Edits the content text as long as no account has started sending. Video and cover can't be replaced.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const db = getDb(event)
  const res = await updateContent(db, ctx.workspace.id, id, {
    title: body.title as string | null,
    text: body.text as string | null,
    hashtags: body.hashtags as string | null,
    platformText: (body.platformText ?? {}) as ContentInput['platformText'],
    tiktok: body.tiktok === undefined ? undefined : (body.tiktok ?? null) as ContentInput['tiktok'],
    youtube: body.youtube === undefined ? undefined : (body.youtube ?? null) as ContentInput['youtube'],
    tiktokDirect: await tiktokDirect(event, ctx.workspace.id),
    // Per-account text, keyed by target id. null removes that account's custom text.
    targets: body.targets && typeof body.targets === 'object' ? body.targets as Record<string, { title?: string | null, caption?: string | null } | null> : undefined,
    createdBy: ctx.user.id,
  })
  if (!res.ok) throw apiError(res.status, res.code, res.fields ? { fields: res.fields } : {})
  const [content] = await loadContents(db, ctx.workspace.id, { ids: [id] })
  return { content }
})
