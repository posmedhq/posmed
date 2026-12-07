// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { findClashes } from '../../publishing/clashes'

// Clash check before scheduling. Body slots [{channelId, at}] (at in milliseconds), optional excludeContentId
// to ignore targets of the content being edited. Warning only, never rejects anything.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const slots = (Array.isArray(body.slots) ? body.slots : []).slice(0, 50)
    .map(s => ({ channelId: String((s as Record<string, unknown>)?.channelId ?? ''), at: Number((s as Record<string, unknown>)?.at) }))
  const excludeContentId = typeof body.excludeContentId === 'string' ? body.excludeContentId : undefined
  return { clashes: await findClashes(getDb(event), ctx.workspace.id, slots, { excludeContentId }) }
})
