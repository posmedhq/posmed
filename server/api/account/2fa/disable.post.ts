// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { userMfa } from '../../../db/schema'

// Turns 2FA off with the password. The secret and backup codes are deleted.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  await assertPassword(event, auth.user.id, body.password)
  await getDb(event).delete(userMfa).where(eq(userMfa.userId, auth.user.id))
  // Turning 2FA off signs out every other device, so a stolen session can't quietly keep going without it.
  const revoked = await revokeOtherSessions(event, auth.user.id, auth.sessionId)
  return { ok: true, revoked }
})
