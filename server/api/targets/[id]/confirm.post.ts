// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { confirmManual } from '../../../publishing/targets'

// Marks a TikTok inbox target as posted from the phone.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const res = await confirmManual(getDb(event), ctx.workspace.id, getRouterParam(event, 'id') ?? '', ctx.user.id)
  if (!res.ok) throw apiError(res.status, res.code)
  return { target: { id: res.target.id, status: res.target.status, scheduledAt: res.target.scheduledAt } }
})
