// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../../db/schema'

// Invite details for the /invite/[token] page. Only someone holding the link can see them.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const invite = await findInvite(db, getRouterParam(event, 'token') ?? '')
  if (!invite) throw apiError(404, 'invite_not_found')
  const auth = await getAuth(event)
  const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, invite.email)).limit(1)
  return {
    workspaceName: invite.workspaceName,
    inviterName: invite.inviterName,
    email: invite.email,
    role: invite.role,
    status: invite.status,
    accountExists: Boolean(account),
    signedInAs: auth?.user.email ?? null,
  }
})
