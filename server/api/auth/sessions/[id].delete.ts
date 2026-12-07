// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Sign out one device. If it's the current session, the cookie is cleared too.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f]{64}$/.test(id)) throw apiError(404, 'not_found')
  if (!await revokeSession(event, auth.user.id, id)) throw apiError(404, 'not_found')
  if (id === auth.sessionId) clearSessionCookie(event)
  return { ok: true }
})
