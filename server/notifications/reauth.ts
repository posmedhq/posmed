// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq } from 'drizzle-orm'
import { channels, channelTokens } from '../db/schema'
import { batch } from '../db/helpers'
import type { Db } from '../db/types'
import { insertLog, insertNotification } from './record'

// Marks a social account as needing reconnection, plus a notification and a Riwayat sistem entry. The status change
// is conditional (only from active), so two workers hitting a dead token at the same time don't create
// duplicate notifications. true means this call just marked the account.
export async function markChannelReauth(db: Db, channelId: string, reason: string, now = Date.now()): Promise<boolean> {
  const lastError = reason.slice(0, 300)
  const [changed] = await db.update(channels).set({ status: 'reauth_required', updatedAt: now })
    .where(and(eq(channels.id, channelId), eq(channels.status, 'active')))
    .returning({ workspaceId: channels.workspaceId, platform: channels.platform, displayName: channels.displayName, handle: channels.handle })
  if (!changed) {
    await db.update(channelTokens).set({ lastError }).where(eq(channelTokens.channelId, channelId))
    return false
  }
  await batch(db, [
    db.update(channelTokens).set({ lastError }).where(eq(channelTokens.channelId, channelId)),
    insertNotification(db, { workspaceId: changed.workspaceId, event: 'reauth_required', data: { channel: changed.handle ?? changed.displayName, platform: changed.platform, error: lastError }, now }),
    insertLog(db, { workspaceId: changed.workspaceId, source: 'platform', level: 'warn', code: 'channel_reauth_required', data: { channel: changed.handle ?? changed.displayName, platform: changed.platform, reason: lastError }, refType: 'channel', refId: channelId, now }),
  ])
  return true
}
