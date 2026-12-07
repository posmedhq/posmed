// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { rescheduleTarget } from '../../../../publishing/targets'
import { findClashes } from '../../../../publishing/clashes'
import { loadContents } from '../../../../publishing/views'

// Reschedule one target. Body scheduled_at, ISO 8601 with a time zone or UTC milliseconds. Only targets not yet
// sent (draft, scheduled, awaiting verification) can be changed. clash holds a warning when the same account
// already has a post within 30 minutes, the schedule is still saved.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const id = getRouterParam(event, 'id') ?? ''
  await assertTargetForKey(db, key, id)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const at = parseTime(body.scheduled_at)
  if (at === null) throw apiError(422, 'invalid_input', { fields: { scheduled_at: 'invalid' } })
  const res = await rescheduleTarget(db, key.workspaceId, id, at, key.userId, 'api', Date.now(), await scheduleHorizonDays(event, key.workspaceId))
  if (!res.ok) throw apiError(res.status, res.code)
  const [clash] = res.target.channelId
    ? await findClashes(db, key.workspaceId, [{ channelId: res.target.channelId, at: res.target.scheduledAt }], { excludeContentId: res.target.contentId })
    : []
  const [content] = await loadContents(db, key.workspaceId, { ids: [res.target.contentId] })
  return {
    target: v1Target(content!.targets.find(t => t.id === id)!),
    clash: clash
      ? { scheduled_at: iso(clash.at), near: v1ClashNear(key, clash.others), suggestion: iso(clash.suggestion) }
      : null,
  }
})
