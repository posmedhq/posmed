// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Notification settings for the active workspace. The bot token is never returned.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  return { telegram: telegramView(await loadTelegramRow(event, ctx.workspace.id)) }
})
