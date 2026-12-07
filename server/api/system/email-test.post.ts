// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { testEmail } from '../../email/templates'
import { EmailSendError } from '../../email/providers'

// Sends a test email to the owner who pressed the button, to confirm the provider and sender domain are right.
// The provider's error message is shown as is, because it's the most helpful part (unverified domain,
// wrong API key, and so on).
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const cfg = emailConfig(event)
  if (!cfg) throw apiError(409, 'email_not_configured')
  try {
    await sendEmail(event, testEmail(ctx.user.locale ?? 'id', ctx.user.email, { provider: cfg.provider, origin: publicOrigin(event) }))
  }
  catch (err) {
    if (err instanceof EmailSendError) throw apiError(502, 'email_send_failed', { detail: `${err.status} ${err.body}`.slice(0, 500) })
    throw err
  }
  return { ok: true, to: ctx.user.email }
})
