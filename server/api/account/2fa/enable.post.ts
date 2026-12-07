// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { userMfa } from '../../../db/schema'

// Turns 2FA on once both the authenticator code and the password check out. Returns the backup codes only once,
// then signs out every other session.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  await assertPassword(event, auth.user.id, body.password)
  const row = await loadMfa(db, auth.user.id)
  if (!row?.totpSecretEnc) throw apiError(409, 'mfa_not_started')
  if (row.enabledAt) throw apiError(409, 'mfa_already_enabled')
  const secret = await decryptSecret(row.totpSecretEnc, encryptionKey(event))
  const step = verifyTotp(secret, String(body.code ?? ''), null)
  if (step === null) throw apiError(422, 'invalid_input', { fields: { code: 'wrong_code' } })

  const codes = generateBackupCodes()
  await db.update(userMfa)
    .set({ enabledAt: Date.now(), lastTotpStep: step, backupCodesJson: JSON.stringify(await hashBackupCodes(codes)) })
    .where(eq(userMfa.userId, auth.user.id))
  const revoked = await revokeOtherSessions(event, auth.user.id, auth.sessionId)
  return { ok: true, backupCodes: codes, revoked }
})
