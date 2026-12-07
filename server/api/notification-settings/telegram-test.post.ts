// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users, workspaceIntegrations } from '../../db/schema'
import { telegramCall, TelegramError, telegramTestText } from '../../notifications/telegram'

// Sends a test message to the stored chat. The result is saved as the channel status.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const row = await loadTelegramRow(event, ctx.workspace.id)
  const view = telegramView(row)
  if (!row?.secretEnc || !view.chatId) throw apiError(409, 'telegram_not_configured')

  const [me] = await getDb(event).select({ locale: users.locale }).from(users).where(eq(users.id, ctx.user.id)).limit(1)
  let error: string | null = null
  try {
    const token = await decryptSecret(row.secretEnc, encryptionKey(event))
    await telegramCall(token, 'sendMessage', { chat_id: view.chatId, text: telegramTestText(me?.locale === 'en' ? 'en' : 'id'), parse_mode: 'HTML' })
  }
  catch (err) {
    error = err instanceof TelegramError ? err.message : 'Token bot tidak bisa dibuka, simpan ulang token.'
  }
  const now = Date.now()
  await getDb(event).update(workspaceIntegrations)
    .set(error ? { status: 'error', lastError: error, verifiedAt: null, updatedAt: now } : { status: 'ok', lastError: null, verifiedAt: now, updatedAt: now })
    .where(eq(workspaceIntegrations.id, row.id))
  return { ok: !error, error, telegram: telegramView(await loadTelegramRow(event, ctx.workspace.id)) }
})
