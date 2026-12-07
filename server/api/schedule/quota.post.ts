// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { checkPostQuota } from '../../publishing/plan-quota'

// Plan limit check while the upload form is still being filled, so a full day shows up before the video is sent and
// the Schedule button is pressed. Body posts [{platform, at}] (at in milliseconds). Same check as saving, nothing is
// stored. Plans without limits (CE) always answer null.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const posts = (Array.isArray(body.posts) ? body.posts : []).slice(0, 50)
    .map(p => ({ platform: String((p as Record<string, unknown>)?.platform ?? ''), scheduledAt: Number((p as Record<string, unknown>)?.at) }))
    .filter(p => p.platform && Number.isFinite(p.scheduledAt))
  return { problem: await checkPostQuota(getDb(event), ctx.workspace.id, posts) }
})
