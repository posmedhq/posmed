// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Sign out every other session. The current one stays signed in.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const revoked = await revokeOtherSessions(event, auth.user.id, auth.sessionId)
  return { ok: true, revoked }
})
