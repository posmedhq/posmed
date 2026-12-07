// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { pauseBrand } from '../../../publishing/brand-pause'

// Pauses a brand. The worker holds its scheduled targets until the brand is resumed.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const res = await pauseBrand(getDb(event), ctx.workspace.id, getRouterParam(event, 'id') ?? '')
  if (!res.ok) throw apiError(res.status, res.code)
  return { pausedAt: res.pausedAt, held: res.held }
})
