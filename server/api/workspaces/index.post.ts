// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { workspaceMembers, workspaces } from '../../db/schema'

// Creates a new workspace owned by the user and makes it active right away.
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const name = cleanText(body.name, 100)
  if (!name) throw apiError(422, 'invalid_input', { fields: { name: 'required' } })
  const db = getDb(event)
  if (!await canCreateWorkspace(db, auth.user.id)) throw apiError(403, 'workspace_limit')

  const now = Date.now()
  const id = ulid(now)
  await batch(db, [
    db.insert(workspaces).values({ id, slug: workspaceSlug(name, id), name, ownerUserId: auth.user.id, timezone: 'Asia/Jakarta', createdAt: now }),
    db.insert(workspaceMembers).values({ workspaceId: id, userId: auth.user.id, role: 'owner', createdAt: now }),
  ])
  setWorkspaceCookie(event, id)
  return { ok: true, id }
})
