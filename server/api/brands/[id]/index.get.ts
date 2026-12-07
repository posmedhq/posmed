// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const [brand] = await loadBrands(getDb(event), ctx.workspace.id, getRouterParam(event, 'id') ?? '')
  if (!brand) throw apiError(404, 'not_found')
  return { brand }
})
