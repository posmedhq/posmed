// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { userMfa } from '../../../db/schema'

// Regenerates the 10 backup codes. The old ones stop working right away.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  await assertPassword(event, auth.user.id, body.password)
  const row = await loadMfa(db, auth.user.id)
  if (!row?.enabledAt) throw apiError(409, 'mfa_not_enabled')
  const codes = generateBackupCodes()
  await db.update(userMfa).set({ backupCodesJson: JSON.stringify(await hashBackupCodes(codes)) }).where(eq(userMfa.userId, auth.user.id))
  return { ok: true, backupCodes: codes }
})
