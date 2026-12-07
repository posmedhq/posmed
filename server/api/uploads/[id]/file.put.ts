// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { writeLocalUpload } from '../../../media/upload-ops'

// Upload destination for the server disk (CE Docker), from the dashboard.
export default defineEventHandler(async (event) => {
  const actor = await requireSessionActor(event)
  await writeLocalUpload(event, actor, getRouterParam(event, 'id') ?? '')
  return { ok: true }
})
