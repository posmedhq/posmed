// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, count, eq, gte, inArray } from 'drizzle-orm'
import { channels, channelTokens, targets } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { insertLog, insertNotification } from '../notifications/record'

// Reconnect deadline per account: the date the token can no longer be refreshed without signing in again. So it
// doesn't fail silently, the user gets told 7 days and 1 day before, and "Akun sosmed" shows the date.
//
// - TikTok: the refresh token lasts 365 days (refreshExpiresAt from TikTok, updated on every refresh).
// - YouTube: only when Google limits the refresh token (refresh_token_expires_in), for example time-limited consent.
// - Facebook and Instagram: user tokens (Instagram without a Page) last about 60 days, and Meta data access
//   ends 90 days after the last login (dataAccessExpiresAt, updated by the weekly token check). Page tokens
//   themselves don't expire.

const DAY = 86_400_000
export const REAUTH_STAGES = [7, 1] as const

interface TokenLike { expiresAt: number | null, refreshTokenEnc: string | null, extraJson: string | null }

function extraOf(json: string | null): Record<string, unknown> {
  if (!json) return {}
  try {
    return JSON.parse(json) as Record<string, unknown>
  }
  catch {
    return {}
  }
}

export function reauthDeadline(platform: string, token: TokenLike | null | undefined): number | null {
  if (!token) return null
  const extra = extraOf(token.extraJson)
  const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null)
  const list: (number | null)[] = []
  if (platform === 'tiktok' || platform === 'youtube') list.push(num(extra.refreshExpiresAt))
  if (platform === 'facebook' || platform === 'instagram') {
    // A token with an expiry date and no refresh token is a user token, not a Page token.
    if (!token.refreshTokenEnc) list.push(num(token.expiresAt))
    list.push(num(extra.dataAccessExpiresAt))
  }
  const valid = list.filter((v): v is number => v !== null)
  return valid.length ? Math.min(...valid) : null
}

// Reminder stage that's due: 1 when a day or less is left, 7 when a week or less is left.
export function reauthStage(deadline: number, now: number): 7 | 1 | null {
  const left = deadline - now
  if (left <= 0) return null
  if (left <= DAY) return 1
  if (left <= 7 * DAY) return 7
  return null
}

export interface ReauthReminderResult { reminded: number }

// Sends due reminders. The stages already sent are stored in the token's extra_json along with the deadline,
// so nothing goes out twice, and they're recomputed if the deadline changes after a re-login or refresh.
export async function remindReauth(db: Db, now = Date.now()): Promise<ReauthReminderResult> {
  const result: ReauthReminderResult = { reminded: 0 }
  const rows = await db.select({ channel: channels, token: channelTokens }).from(channels)
    .innerJoin(channelTokens, eq(channelTokens.channelId, channels.id))
    .where(eq(channels.status, 'active'))
  for (const { channel, token } of rows) {
    const deadline = reauthDeadline(channel.platform, token)
    if (!deadline) continue
    const stage = reauthStage(deadline, now)
    if (!stage) continue
    const extra = extraOf(token.extraJson)
    const prev = extra.reauthReminder as { deadline?: number, stage?: number } | undefined
    if (prev?.deadline === deadline && (prev.stage ?? 99) <= stage) continue
    // Schedules falling after the deadline will fail unless the account is reconnected.
    const [affected] = await db.select({ n: count() }).from(targets)
      .where(and(eq(targets.channelId, channel.id), inArray(targets.status, ['scheduled', 'draft']), gte(targets.scheduledAt, deadline)))
    const name = channel.handle ?? channel.displayName
    await batch(db, [
      db.update(channelTokens).set({ extraJson: JSON.stringify({ ...extra, reauthReminder: { deadline, stage } }) }).where(eq(channelTokens.channelId, channel.id)),
      insertNotification(db, { workspaceId: channel.workspaceId, event: 'reauth_required', data: { channel: name, platform: channel.platform, deadline, targets: affected?.n ?? 0 }, now }),
      insertLog(db, { workspaceId: channel.workspaceId, source: 'platform', level: 'warn', code: 'channel_reauth_soon', data: { channel: name, platform: channel.platform, deadline, stage }, refType: 'channel', refId: channel.id, now }),
    ])
    result.reminded++
  }
  return result
}
