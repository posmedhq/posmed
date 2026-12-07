// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { workspaceIntegrations } from '../../db/schema'
import { TELEGRAM_EVENTS, telegramCall, TelegramError, validBotToken, validChatId, type TelegramConfig } from '../../notifications/telegram'

// Saves the Telegram channel. An empty token means keep the current one. A new token is checked with getMe,
// which also fetches the bot username for display.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<{ telegram?: Record<string, unknown> }>(event).catch(() => null)
  const input = body?.telegram
  if (!input || typeof input !== 'object') throw apiError(422, 'invalid_input')

  const fields: Record<string, string> = {}
  const enabled = input.enabled === true
  const chatId = typeof input.chatId === 'string' ? input.chatId.trim() : ''
  const token = typeof input.token === 'string' ? input.token.trim() : ''
  if (chatId && !validChatId(chatId)) fields.chatId = 'invalid_chat_id'
  if (token && !validBotToken(token)) fields.token = 'invalid_bot_token'

  const existing = await loadTelegramRow(event, ctx.workspace.id)
  const previous = telegramView(existing)
  if (enabled && !chatId) fields.chatId = 'required'
  if (enabled && !token && !existing?.secretEnc) fields.token = 'required'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  let botUsername = previous.botUsername
  if (token) {
    try {
      const me = await telegramCall<{ username?: string }>(token, 'getMe')
      botUsername = me.username ?? null
    }
    catch (err) {
      if (err instanceof TelegramError && err.permanent) throw apiError(422, 'invalid_input', { fields: { token: 'invalid_bot_token' } })
      throw apiError(502, 'telegram_unreachable')
    }
  }

  const events = Object.fromEntries(TELEGRAM_EVENTS.map((e) => {
    const v = (input.events as Record<string, unknown> | undefined)?.[e]
    return [e, typeof v === 'boolean' ? v : previous.events[e]]
  })) as TelegramConfig['events']
  const config: TelegramConfig = { enabled, chatId: chatId || null, botUsername, events }
  const secretEnc = token ? await encryptSecret(token, encryptionKey(event)) : existing?.secretEnc ?? null
  // Status is retested when the token or chat changes. Changing only the notification types leaves it alone.
  const changed = !!token || chatId !== (previous.chatId ?? '')
  const now = Date.now()
  const values = {
    configJson: JSON.stringify(config),
    secretEnc,
    ...(changed ? { status: 'untested' as const, lastError: null, verifiedAt: null } : {}),
    updatedAt: now,
  }
  await getDb(event).insert(workspaceIntegrations)
    .values({ id: ulid(now), workspaceId: ctx.workspace.id, kind: 'telegram', createdAt: now, ...values })
    .onConflictDoUpdate({ target: [workspaceIntegrations.workspaceId, workspaceIntegrations.kind], set: values })
  return { telegram: telegramView(await loadTelegramRow(event, ctx.workspace.id)) }
})
