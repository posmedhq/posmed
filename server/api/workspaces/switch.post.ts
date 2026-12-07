// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Switch the active workspace. A workspace the user doesn't belong to gets a 404, same as one that doesn't exist.
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const id = typeof body.id === 'string' ? body.id : ''
  const membership = id ? await findMembership(getDb(event), auth.user.id, id) : null
  if (!membership) throw apiError(404, 'not_found')
  setWorkspaceCookie(event, membership.id)
  return { ok: true }
})
