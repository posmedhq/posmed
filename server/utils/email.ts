// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { EMAIL_PROVIDERS, EmailSendError, sendWith, type EmailConfig, type EmailMessage, type EmailProvider } from '../email/providers'
import { systemSettings } from '../db/schema'

// Instance system email (forgot password, invites, test email). On CE it's configured through env, because
// forgot password happens before login and applies to the whole instance:
//   POSMED_EMAIL_PROVIDER  resend, brevo, postmark, mailgun, sendgrid, mailersend, or mailtrap. For testing, use
//                          mailtrap-sandbox (emails land in a Mailtrap inbox), or log to print emails to the server
//                          log without sending, no API key needed.
//   POSMED_EMAIL_API_KEY   API key from the provider
//   POSMED_EMAIL_FROM      sender, for example "Posmed <noreply@contoh.id>", the domain must be verified
//   POSMED_EMAIL_DOMAIN    Mailgun only, sending domain
//   POSMED_EMAIL_REGION    Mailgun only, set eu for European accounts
//   POSMED_EMAIL_INBOX     mailtrap-sandbox only, the inbox id from the Sandbox API URL
// Without the first three, email is off and passwords are reset with a command on the server.
export function emailConfig(event: H3Event | undefined): EmailConfig | null {
  const provider = readEnv(event, 'POSMED_EMAIL_PROVIDER')?.toLowerCase() as EmailProvider | undefined
  const apiKey = readEnv(event, 'POSMED_EMAIL_API_KEY') ?? (provider === 'log' ? 'log' : undefined)
  const from = readEnv(event, 'POSMED_EMAIL_FROM') ?? (provider === 'log' ? 'Posmed <posmed@localhost>' : undefined)
  if (!provider || !apiKey || !from || !EMAIL_PROVIDERS.includes(provider)) return null
  if (provider === 'mailgun' && !readEnv(event, 'POSMED_EMAIL_DOMAIN')) return null
  if (provider === 'mailtrap-sandbox' && !readEnv(event, 'POSMED_EMAIL_INBOX')) return null
  return { provider, apiKey, from, domain: readEnv(event, 'POSMED_EMAIL_DOMAIN'), region: readEnv(event, 'POSMED_EMAIL_REGION'), inbox: readEnv(event, 'POSMED_EMAIL_INBOX') }
}

export const EMAIL_LAST_ATTEMPT = 'email.last_attempt'
export interface EmailAttempt { at: number, ok: boolean, provider: string, error?: string }

export async function sendEmail(event: H3Event, msg: EmailMessage): Promise<void> {
  const cfg = emailConfig(event)
  if (!cfg) throw apiError(409, 'email_not_configured')
  try {
    await sendWith(cfg, msg)
    await recordAttempt(event, { at: Date.now(), ok: true, provider: cfg.provider })
  }
  catch (err) {
    const error = err instanceof EmailSendError ? `${err.status} ${err.body}`.slice(0, 300) : err instanceof Error ? err.message.slice(0, 300) : 'unknown'
    await recordAttempt(event, { at: Date.now(), ok: false, provider: cfg.provider, error })
    throw err
  }
}

// The last send attempt, shown in Status sistem so a broken provider shows up there instead of only in the server log.
// The recipient isn't stored. Recording never breaks sending.
async function recordAttempt(event: H3Event, attempt: EmailAttempt) {
  const valueJson = JSON.stringify(attempt)
  await getDb(event).insert(systemSettings).values({ key: EMAIL_LAST_ATTEMPT, valueJson, updatedBy: 'email', updatedAt: attempt.at })
    .onConflictDoUpdate({ target: systemSettings.key, set: { valueJson, updatedAt: attempt.at } })
    .catch(() => {})
}
