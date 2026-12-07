// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { asc, eq } from 'drizzle-orm'
import { brandChannels, brands, channels, channelTokens } from '../../db/schema'
import { reauthDeadline } from '../../publishing/reauth-deadline'

// Social accounts connected to the team, without tokens, with the brands that use each account.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const rows = await db.select().from(channels).where(eq(channels.workspaceId, ctx.workspace.id)).orderBy(asc(channels.createdAt))
  const links = await db.select({ channelId: brandChannels.channelId, id: brands.id, name: brands.name })
    .from(brandChannels).innerJoin(brands, eq(brands.id, brandChannels.brandId))
    .where(eq(brands.workspaceId, ctx.workspace.id)).orderBy(asc(brands.name))
  // Per-account reconnect deadline, read from the token without sending the token.
  const tokens = await db.select({ channelId: channelTokens.channelId, expiresAt: channelTokens.expiresAt, refreshTokenEnc: channelTokens.refreshTokenEnc, extraJson: channelTokens.extraJson })
    .from(channelTokens).innerJoin(channels, eq(channels.id, channelTokens.channelId)).where(eq(channels.workspaceId, ctx.workspace.id))
  return {
    channels: rows.map(r => ({
      ...publicChannel(r, reauthDeadline(r.platform, tokens.find(tk => tk.channelId === r.id))),
      brands: links.filter(l => l.channelId === r.id).map(l => ({ id: l.id, name: l.name })),
    })),
  }
})
