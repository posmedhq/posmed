// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

export default defineEventHandler(async (event) => {
  const auth = await getAuth(event)
  if (auth) await revokeSession(event, auth.user.id, auth.sessionId)
  clearSessionCookie(event)
  return { ok: true }
})
