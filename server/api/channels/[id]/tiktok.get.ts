// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { channels } from '../../../db/schema'
import { queryCreatorInfo, TiktokError } from '../../../platforms/tiktok'

// TikTok account info for the form panel: app mode, account name, privacy options, interactions turned off on the
// account, and max duration. The Direct Post audit requires these to come straight from creator_info.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const [channel] = await getDb(event).select().from(channels)
    .where(and(eq(channels.id, getRouterParam(event, 'id') ?? ''), eq(channels.workspaceId, ctx.workspace.id), eq(channels.platform, 'tiktok'))).limit(1)
  if (!channel) throw apiError(404, 'not_found')
  const direct = await tiktokDirect(event, ctx.workspace.id)
  if (!direct) return { mode: 'inbox' as const, creator: null, error: null }
  try {
    const token = await tiktokAccessToken(event, channel)
    return { mode: 'direct' as const, creator: await queryCreatorInfo(token), error: null }
  }
  catch (err) {
    const code = (err as { data?: { code?: string } }).data?.code ?? (err instanceof TiktokError ? err.code : 'unreachable')
    return { mode: 'direct' as const, creator: null, error: code }
  }
})
