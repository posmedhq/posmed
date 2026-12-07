// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import { users, workspaceInvites, workspaceMembers } from '../../db/schema'

// Members of the active workspace. Invites still pending are visible only to the workspace owner.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const members = await db.select({ userId: users.id, name: users.name, email: users.email, avatarImageId: users.avatarImageId, role: workspaceMembers.role, createdAt: workspaceMembers.createdAt })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, ctx.workspace.id))
    .orderBy(asc(workspaceMembers.createdAt))
  const invites = ctx.workspace.role === 'owner'
    ? await db.select({ id: workspaceInvites.id, email: workspaceInvites.email, role: workspaceInvites.role, expiresAt: workspaceInvites.expiresAt, createdAt: workspaceInvites.createdAt })
        .from(workspaceInvites)
        .where(and(eq(workspaceInvites.workspaceId, ctx.workspace.id), isNull(workspaceInvites.acceptedAt), gt(workspaceInvites.expiresAt, Date.now())))
        .orderBy(asc(workspaceInvites.createdAt))
    : []
  return {
    members: members.map(({ avatarImageId, ...m }) => ({ ...m, avatarUrl: imageUrl(avatarImageId), you: m.userId === ctx.user.id, workspaceOwner: m.userId === ctx.workspace.ownerUserId })),
    invites,
  }
})
