// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { rescheduleTarget } from '../../../publishing/targets'
import { findClashes } from '../../../publishing/clashes'

// Reschedule one target. scheduledAt in UTC milliseconds, source is drag from the calendar or manual from the form.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const res = await rescheduleTarget(getDb(event), ctx.workspace.id, getRouterParam(event, 'id') ?? '', Number(body.scheduledAt), ctx.user.id, body.source === 'drag' ? 'drag' : 'manual', Date.now(), await scheduleHorizonDays(event, ctx.workspace.id))
  if (!res.ok) throw apiError(res.status, res.code)
  // The reschedule is still saved. A clash on the same account is only returned as a warning.
  const [clash] = res.target.channelId
    ? await findClashes(getDb(event), ctx.workspace.id, [{ channelId: res.target.channelId, at: res.target.scheduledAt }], { excludeContentId: res.target.contentId })
    : []
  return { target: { id: res.target.id, status: res.target.status, scheduledAt: res.target.scheduledAt }, clash: clash ?? null }
})
