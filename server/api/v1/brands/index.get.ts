// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Brands this API key can use, with their accounts, default times, and pause status.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const list = await loadBrands(getDb(event), key.workspaceId, key.brandId ?? undefined)
  return { brands: list.map(v1Brand) }
})
