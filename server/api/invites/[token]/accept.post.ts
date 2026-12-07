// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, isNull } from 'drizzle-orm'
import { users, workspaceInvites, workspaceMembers } from '../../../db/schema'

// Accepts an invite. If already signed in with the invited email, joins right away. If that email has no
// account yet, one is created from the name and password in this form. If it has one, the user must sign in first.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const ip = clientIp(event) ?? 'unknown'
  const limited = await consumeRateLimit(db, `invite:ip:${ip}`, LIMITS.setupIp.limit, LIMITS.setupIp.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })

  const invite = await findInvite(db, getRouterParam(event, 'token') ?? '')
  if (!invite) throw apiError(404, 'invite_not_found')
  if (invite.status !== 'valid') throw apiError(410, `invite_${invite.status}`)

  const now = Date.now()
  const markUsed = db.update(workspaceInvites).set({ acceptedAt: now }).where(and(eq(workspaceInvites.id, invite.id), isNull(workspaceInvites.acceptedAt)))
  const auth = await getAuth(event)

  if (auth) {
    if (auth.user.email !== invite.email) throw apiError(409, 'wrong_account')
    // While multiple workspaces are on hold, it's one user per workspace, so someone already in another team
    // can't join a second one, since the UI has no way to switch yet.
    if (!useAppConfig().posmed.features.multiWorkspace) {
      const current = await listWorkspaces(db, auth.user.id)
      if (current.some(w => w.id !== invite.workspaceId)) throw apiError(409, 'already_in_team')
    }
    try {
      await batch(db, [
        db.insert(workspaceMembers).values({ workspaceId: invite.workspaceId, userId: auth.user.id, role: invite.role, invitedBy: invite.invitedBy, createdAt: now }),
        markUsed,
      ])
    }
    catch (err) {
      if (!isUniqueViolation(err)) throw err
      await markUsed
    }
    setWorkspaceCookie(event, invite.workspaceId)
    return { ok: true }
  }

  const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, invite.email)).limit(1)
  if (account) throw apiError(409, 'login_required')

  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const name = cleanText(body.name, 100)
  const password = typeof body.password === 'string' ? body.password : ''
  const fields: Record<string, string> = {}
  if (!name) fields.name = 'required'
  const problem = passwordProblem(password, { email: invite.email, name: name ?? undefined })
  if (problem) fields.password = problem
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  if (!await verifyTurnstile(event, body.turnstileToken)) throw apiError(400, 'turnstile_failed')

  // New accounts from an invite get the edition's default plan, see newAccountPlan(). The email counts as verified:
  // the invite was made out to it by the team owner.
  const userId = ulid(now)
  try {
    await batch(db, [
      db.insert(users).values({ id: userId, email: invite.email, name: name!, locale: validLocale(body.locale), passwordHash: await hashPassword(password, passwordPepper(event)), plan: newAccountPlan(event), billingAnchorAt: now, emailVerifiedAt: now, lastLoginAt: now, createdAt: now }),
      db.insert(workspaceMembers).values({ workspaceId: invite.workspaceId, userId, role: invite.role, invitedBy: invite.invitedBy, createdAt: now }),
      markUsed,
    ])
  }
  catch (err) {
    if (isUniqueViolation(err)) throw apiError(409, 'login_required')
    throw err
  }
  await createSession(event, userId, false)
  setWorkspaceCookie(event, invite.workspaceId)
  return { ok: true }
})
