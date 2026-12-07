// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { asc, eq } from 'drizzle-orm'
import { brandChannels, brands, channels } from '../../db/schema'

// Connected social accounts, without tokens, with the brands that use them. A key restricted to one brand only
// sees that brand's accounts.
export default defineEventHandler(async (event) => {
  const key = await requireApiKey(event)
  const db = getDb(event)
  const rows = await db.select().from(channels).where(eq(channels.workspaceId, key.workspaceId)).orderBy(asc(channels.createdAt))
  const links = await db.select({ channelId: brandChannels.channelId, id: brands.id, slug: brands.slug })
    .from(brandChannels).innerJoin(brands, eq(brands.id, brandChannels.brandId))
    .where(eq(brands.workspaceId, key.workspaceId)).orderBy(asc(brands.name))
  return {
    accounts: rows
      .map(r => ({ row: r, brands: links.filter(l => l.channelId === r.id) }))
      .filter(a => !key.brandId || a.brands.some(b => b.id === key.brandId))
      .map(({ row: r, brands: list }) => ({
        id: r.id,
        platform: r.platform,
        handle: r.handle,
        name: r.displayName,
        status: r.status,
        brands: list.map(b => b.slug),
      })),
  }
})
