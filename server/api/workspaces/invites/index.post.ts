// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { users, workspaceInvites, workspaceMembers } from '../../../db/schema'
import { inviteEmail } from '../../../email/templates'

// Creates an invite link for one email. An older unused invite for the same email is replaced.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const email = normalizeEmail(body.email)
  const role = body.role === 'owner' ? 'owner' : body.role === 'editor' || body.role === undefined ? 'editor' : null
  const fields: Record<string, string> = {}
  if (!email) fields.email = 'invalid_email'
  if (!role) fields.role = 'required'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  const [existing] = await db.select({ id: users.id }).from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(users.email, email!))).limit(1)
  if (existing) throw apiError(409, 'already_member')

  await db.delete(workspaceInvites).where(and(eq(workspaceInvites.workspaceId, ctx.workspace.id), eq(workspaceInvites.email, email!), isNull(workspaceInvites.acceptedAt)))
  if (!await canAddMember(db, ctx.workspace.id)) throw apiError(403, 'member_limit')

  const now = Date.now()
  const token = randomToken(32)
  const id = ulid(now)
  await db.insert(workspaceInvites).values({ id, workspaceId: ctx.workspace.id, email: email!, role: role!, tokenHash: await sha256Hex(token), expiresAt: now + INVITE_TTL, createdBy: ctx.user.id, createdAt: now })
  const link = `${publicOrigin(event)}/invite/${token}`
  // With an email provider configured, the invite is also emailed. The link is still returned for manual
  // copying, and a failed send doesn't cancel the invite.
  let emailed = false
  if (emailConfig(event)) {
    try {
      await sendEmail(event, inviteEmail(ctx.user.locale ?? 'id', email!, { inviter: ctx.user.name, workspace: ctx.workspace.name, link, days: Math.round(INVITE_TTL / 86_400_000) }))
      emailed = true
    }
    catch (err) {
      console.error('[posmed] email undangan gagal dikirim', err instanceof Error ? err.message : err)
    }
  }
  return { ok: true, id, link, expiresAt: now + INVITE_TTL, emailed }
})
