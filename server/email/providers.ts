// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Email provider adapters over HTTP APIs (no SMTP in any edition). Adding a provider is one entry here:
// how the request is built from the message. Everything uses fetch, so it runs on Workers and Node.

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
}

export interface EmailConfig {
  provider: EmailProvider
  apiKey: string
  // "Posmed <noreply@contoh.id>" or a bare address.
  from: string
  // Mailgun needs a sending domain, and region eu for European accounts.
  domain?: string
  region?: string
  // Mailtrap Sandbox only: the inbox that catches test emails.
  inbox?: string
}

// log sends nothing, it just prints the email to the server log. For development and testing.
export const EMAIL_PROVIDERS = ['resend', 'brevo', 'postmark', 'mailgun', 'sendgrid', 'mailersend', 'mailtrap', 'mailtrap-sandbox', 'log'] as const
export type EmailProvider = typeof EMAIL_PROVIDERS[number]

export function parseFrom(from: string): { email: string, name?: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from)
  if (m) return { email: m[2]!.trim(), ...(m[1] ? { name: m[1].replace(/^"|"$/g, '') } : {}) }
  return { email: from.trim() }
}

const json = (headers: Record<string, string>, body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', 'accept': 'application/json', ...headers },
  body: JSON.stringify(body),
})

export function buildRequest(cfg: Omit<EmailConfig, 'provider'> & { provider: Exclude<EmailProvider, 'log'> }, msg: EmailMessage): { url: string, init: RequestInit } {
  const from = parseFrom(cfg.from)
  switch (cfg.provider) {
    case 'resend':
      return { url: 'https://api.resend.com/emails', init: json({ authorization: `Bearer ${cfg.apiKey}` }, { from: cfg.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }) }
    case 'brevo':
      return { url: 'https://api.brevo.com/v3/smtp/email', init: json({ 'api-key': cfg.apiKey }, { sender: from, to: [{ email: msg.to }], subject: msg.subject, htmlContent: msg.html, textContent: msg.text }) }
    case 'postmark':
      return { url: 'https://api.postmarkapp.com/email', init: json({ 'x-postmark-server-token': cfg.apiKey }, { From: cfg.from, To: msg.to, Subject: msg.subject, HtmlBody: msg.html, TextBody: msg.text, MessageStream: 'outbound' }) }
    case 'mailgun': {
      const host = cfg.region === 'eu' ? 'api.eu.mailgun.net' : 'api.mailgun.net'
      const form = new URLSearchParams({ from: cfg.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text })
      return { url: `https://${host}/v3/${encodeURIComponent(cfg.domain ?? '')}/messages`, init: { method: 'POST', headers: { 'authorization': `Basic ${btoa(`api:${cfg.apiKey}`)}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() } }
    }
    case 'sendgrid':
      return { url: 'https://api.sendgrid.com/v3/mail/send', init: json({ authorization: `Bearer ${cfg.apiKey}` }, { personalizations: [{ to: [{ email: msg.to }] }], from, subject: msg.subject, content: [{ type: 'text/plain', value: msg.text }, { type: 'text/html', value: msg.html }] }) }
    case 'mailersend':
      return { url: 'https://api.mailersend.com/v1/email', init: json({ authorization: `Bearer ${cfg.apiKey}` }, { from, to: [{ email: msg.to }], subject: msg.subject, html: msg.html, text: msg.text }) }
    case 'mailtrap':
      return { url: 'https://send.api.mailtrap.io/api/send', init: json({ authorization: `Bearer ${cfg.apiKey}` }, { from, to: [{ email: msg.to }], subject: msg.subject, html: msg.html, text: msg.text }) }
    // Email Testing: messages land in a Mailtrap inbox instead of the recipient, so any from address works.
    // It has its own host and token, a live Sending token is rejected here and vice versa.
    case 'mailtrap-sandbox':
      return { url: `https://sandbox.api.mailtrap.io/api/send/${encodeURIComponent(cfg.inbox ?? '')}`, init: json({ authorization: `Bearer ${cfg.apiKey}` }, { from, to: [{ email: msg.to }], subject: msg.subject, html: msg.html, text: msg.text }) }
  }
}

export class EmailSendError extends Error {
  constructor(public status: number, public body: string) {
    super(`email_send_failed ${status}`)
  }
}

export async function sendWith(cfg: EmailConfig, msg: EmailMessage, fetcher: typeof fetch = fetch): Promise<void> {
  if (cfg.provider === 'log') {
    console.info(`[posmed] email (provider log) ke ${msg.to}\nSubjek: ${msg.subject}\n\n${msg.text}`)
    return
  }
  const { url, init } = buildRequest({ ...cfg, provider: cfg.provider }, msg)
  const res = await fetcher(url, init)
  if (!res.ok) throw new EmailSendError(res.status, (await res.text().catch(() => '')).slice(0, 1000))
}
