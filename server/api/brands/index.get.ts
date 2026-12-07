// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Every brand in the team with its accounts and default times.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  return { brands: await loadBrands(getDb(event), ctx.workspace.id) }
})
