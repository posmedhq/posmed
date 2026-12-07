// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { telegramCall, TelegramError, validBotToken } from '../../notifications/telegram'

// Helps find the chat ID: reads the latest messages the bot received (getUpdates) and returns their chats.
// Uses the token from the body if given, otherwise the stored one.
interface Update { message?: { chat: Chat }, channel_post?: { chat: Chat }, my_chat_member?: { chat: Chat } }
interface Chat { id: number, type: string, title?: string, username?: string, first_name?: string, last_name?: string }

export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<{ token?: unknown }>(event).catch(() => null) ?? {}
  let token = typeof body.token === 'string' ? body.token.trim() : ''
  if (token && !validBotToken(token)) throw apiError(422, 'invalid_input', { fields: { token: 'invalid_bot_token' } })
  if (!token) {
    const row = await loadTelegramRow(event, ctx.workspace.id)
    if (!row?.secretEnc) throw apiError(422, 'invalid_input', { fields: { token: 'required' } })
    token = await decryptSecret(row.secretEnc, encryptionKey(event))
  }
  try {
    const updates = await telegramCall<Update[]>(token, 'getUpdates', { limit: 50, allowed_updates: ['message', 'channel_post', 'my_chat_member'] })
    const chats = new Map<string, { id: string, type: string, name: string }>()
    for (const u of updates.reverse()) {
      const chat = u.message?.chat ?? u.channel_post?.chat ?? u.my_chat_member?.chat
      if (!chat || chats.has(String(chat.id))) continue
      const name = chat.title ?? ([chat.first_name, chat.last_name].filter(Boolean).join(' ') || (chat.username ? `@${chat.username}` : String(chat.id)))
      chats.set(String(chat.id), { id: String(chat.id), type: chat.type, name })
    }
    return { chats: [...chats.values()] }
  }
  catch (err) {
    if (err instanceof TelegramError && err.permanent) throw apiError(422, 'invalid_input', { fields: { token: 'invalid_bot_token' } })
    // 409: the bot uses a webhook, so getUpdates isn't available.
    if (err instanceof TelegramError && err.status === 409) throw apiError(409, 'telegram_webhook_active')
    throw apiError(502, 'telegram_unreachable')
  }
})
