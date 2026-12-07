// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { mediaUsage } from '../../publishing/retention'

// Storage meter in Pengaturan › Penyimpanan: files still needed and files of finished posts.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  return await mediaUsage(getDb(event), ctx.workspace.id)
})
