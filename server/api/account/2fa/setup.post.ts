// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { userMfa } from '../../../db/schema'

// First step of enabling 2FA: create a new secret and return the URI for the QR code.
// The secret is stored encrypted but stays inactive until confirmed with a code at /enable.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const existing = await loadMfa(db, auth.user.id)
  if (existing?.enabledAt) throw apiError(409, 'mfa_already_enabled')
  const secret = newTotpSecret()
  const totpSecretEnc = await encryptSecret(secret, encryptionKey(event))
  await db.insert(userMfa).values({ userId: auth.user.id, totpSecretEnc, backupCodesJson: null, enabledAt: null, lastTotpStep: null })
    .onConflictDoUpdate({ target: userMfa.userId, set: { totpSecretEnc, backupCodesJson: null, enabledAt: null, lastTotpStep: null } })
  return { uri: totpUri(secret, auth.user.email), secret }
})
