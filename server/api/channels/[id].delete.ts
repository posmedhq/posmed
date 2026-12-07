// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { revokeGoogleToken } from '../../platforms/google'
import { forgetYouTubeData } from '../../publishing/youtube-data'
import { and, eq } from 'drizzle-orm'
import { channels, channelTokens } from '../../db/schema'

// Disconnects a social account: access is revoked on the platform (best effort), then the account and its tokens
// are deleted from Posmed. For YouTube the video IDs, links, and statistics on its posts go too, as YouTube's
// developer policies require once access is revoked.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [row] = await db.select().from(channels).where(and(eq(channels.id, id), eq(channels.workspaceId, ctx.workspace.id))).limit(1)
  if (!row) throw apiError(404, 'not_found')
  const [token] = await db.select().from(channelTokens).where(eq(channelTokens.channelId, row.id)).limit(1)
  if (row.platform === 'youtube' && token) {
    const value = token.refreshTokenEnc ?? token.accessTokenEnc
    await revokeGoogleToken(await decryptSecret(value, encryptionKey(event)).catch(() => ''))
  }
  if (row.platform === 'youtube') await forgetYouTubeData(db, row.id)
  await db.delete(channels).where(eq(channels.id, row.id))
  return { ok: true }
})
