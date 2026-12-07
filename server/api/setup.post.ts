// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { systemSettings, users, workspaceMembers, workspaces } from '../db/schema'

// Creates the owner account and the first workspace. Locked once any account exists.
// The form only asks for name, email, and password, to keep getting started simple.
// The `setup.completed_at` key in system_settings goes in the same batch, so two concurrent requests can't
// both succeed: the second fails on the primary key.
export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const ip = clientIp(event) ?? 'unknown'
  const limited = await consumeRateLimit(db, `setup:ip:${ip}`, LIMITS.setupIp.limit, LIMITS.setupIp.window)
  if (!limited.ok) throw apiError(429, 'rate_limited', { retryAfter: limited.retryAfter })
  if (!await setupRequired(event)) throw apiError(409, 'setup_done')

  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  if (!await verifyTurnstile(event, body.turnstileToken)) throw apiError(400, 'turnstile_failed')

  const name = cleanText(body.name, 100)
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  const fields: Record<string, string> = {}
  if (!name) fields.name = 'required'
  if (!email) fields.email = 'invalid_email'
  const problem = passwordProblem(password, { email: email ?? undefined, name: name ?? undefined })
  if (problem) fields.password = problem
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  const now = Date.now()
  const userId = ulid(now)
  const workspaceId = ulid(now)
  // The first workspace uses the owner's name and the WIB time zone. The UI calls a workspace a team, and its name
  // can be changed in "Pengaturan › Umum". The slug comes from the name, and the workspace ID never changes.
  const workspaceName = name!
  const slug = workspaceSlug(name!, workspaceId)
  const passwordHash = await hashPassword(password, passwordPepper(event))
  try {
    await batch(db, [
      db.insert(systemSettings).values({ key: 'setup.completed_at', valueJson: JSON.stringify(now), updatedBy: userId, updatedAt: now }),
      db.insert(users).values({ id: userId, email: email!, name: name!, locale: validLocale(body.locale), passwordHash, plan: newAccountPlan(event), billingAnchorAt: now, emailVerifiedAt: now, lastLoginAt: now, createdAt: now }),
      db.insert(workspaces).values({ id: workspaceId, slug, name: workspaceName, ownerUserId: userId, timezone: 'Asia/Jakarta', createdAt: now }),
      db.insert(workspaceMembers).values({ workspaceId, userId, role: 'owner', createdAt: now }),
    ])
  }
  catch (err) {
    if (isUniqueViolation(err)) throw apiError(409, 'setup_done')
    throw err
  }
  await createSession(event, userId, true)
  return { ok: true }
})
