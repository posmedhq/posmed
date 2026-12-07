// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { EmailMessage } from './providers'

// System email templates in two languages. Table layout with inline styles, because Outlook and older Gmail
// apps ignore flexbox and <style> blocks. Every email also ships a plain text version.
//
// The logo is loaded from the instance itself ({origin}/logo.png), never from a central Posmed server, so opening
// an email doesn't ping anyone outside the instance. When the image can't load (blocked images, or an instance on
// a private network) the "Posmed" text next to it still carries the header.

type Locale = 'id' | 'en'
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]!)

const ACCENT = '#0b7a6b'
const PROJECT_URL = 'https://github.com/posmedhq/posmed'
const FONT = 'Inter,-apple-system,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif'

interface Mail {
  origin: string
  heading: string
  paragraphs: string[]
  button: { label: string, href: string } | null
  reason: string
}

const madeWith = (locale: Locale) => (locale === 'en' ? 'Made with Posmed' : 'Dibuat dengan Posmed')
const sentFrom = (locale: Locale, host: string) => (locale === 'en' ? `Sent from ${host}` : `Dikirim dari ${host}`)

function hostOf(origin: string) {
  try {
    return new URL(origin).host
  }
  catch {
    return origin
  }
}

function originOf(link: string) {
  try {
    return new URL(link).origin
  }
  catch {
    return ''
  }
}

function layout(locale: Locale, m: Mail) {
  const host = hostOf(m.origin)
  const logo = m.origin
    ? `<img src="${esc(m.origin)}/logo.png" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;border-radius:8px">`
    : ''
  const ps = m.paragraphs.map(p => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1f2a2a">${esc(p)}</p>`).join('')
  const btn = m.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0"><tr><td style="border-radius:8px;background:${ACCENT}">
<a href="${esc(m.button.href)}" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${esc(m.button.label)}</a></td></tr></table>
<p style="margin:0;font-size:13px;line-height:1.5;color:#5b6b6b;word-break:break-all">${esc(m.button.href)}</p>`
    : ''
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(m.heading)}</title></head>
<body style="margin:0;padding:0;background:#f3f6f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f6f5"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:${FONT}">
<tr><td style="background:#ffffff;border-top:4px solid ${ACCENT};border-radius:12px;padding:24px 28px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px"><tr>
<td style="vertical-align:middle"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
${logo ? `<td style="vertical-align:middle;padding-right:10px">${logo}</td>` : ''}<td style="vertical-align:middle;font-size:17px;font-weight:700;color:#1f2a2a">Posmed</td>
</tr></table></td>
<td align="right" style="vertical-align:middle;font-size:12px;color:#6b7a7a">${esc(host)}</td>
</tr></table>
<p style="margin:0 0 8px;font-size:20px;line-height:1.35;font-weight:700;color:#1f2a2a">${esc(m.heading)}</p>
${ps}${btn}
</td></tr>
<tr><td style="padding:16px 28px 0">
<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:#5b6b6b">${esc(m.reason)}</p>
<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7a7a">${esc(sentFrom(locale, host))} · <a href="${PROJECT_URL}" style="color:#5b6b6b">${madeWith(locale)}</a></p>
</td></tr>
</table>
</td></tr></table>
</body></html>`
}

function text(locale: Locale, m: Mail) {
  return [
    m.heading,
    ...m.paragraphs,
    ...(m.button ? [`${m.button.label}\n${m.button.href}`] : []),
    '--',
    m.reason,
    `${sentFrom(locale, hostOf(m.origin))} · ${madeWith(locale)} (${PROJECT_URL})`,
  ].join('\n\n')
}

function message(locale: Locale, to: string, subject: string, m: Mail): EmailMessage {
  return { to, subject, html: layout(locale, m), text: text(locale, m) }
}

export function resetPasswordEmail(locale: Locale, to: string, v: { name: string, link: string, minutes: number }) {
  const origin = originOf(v.link)
  return locale === 'en'
    ? message(locale, to, 'Reset your Posmed password', {
        origin,
        heading: 'Set a new password',
        paragraphs: [`Hi ${v.name}, someone asked to reset the password for this account. The link works once and expires in ${v.minutes} minutes.`],
        button: { label: 'Set a new password', href: v.link },
        reason: 'If you didn\'t ask for this, ignore this email. Your password stays the same.',
      })
    : message(locale, to, 'Reset password Posmed', {
        origin,
        heading: 'Buat password baru',
        paragraphs: [`Halo ${v.name}, ada permintaan reset password untuk akun ini. Link berikut hanya bisa dipakai sekali dan berlaku ${v.minutes} menit.`],
        button: { label: 'Buat password baru', href: v.link },
        reason: 'Kalau kamu tidak memintanya, abaikan email ini. Password tetap sama.',
      })
}

export function verifyEmail(locale: Locale, to: string, v: { name: string, link: string, hours: number }) {
  const origin = originOf(v.link)
  return locale === 'en'
    ? message(locale, to, 'Verify your email for Posmed', {
        origin,
        heading: 'Verify your email',
        paragraphs: [`Hi ${v.name}, confirm this is your email so your scheduled posts can go out. The link expires in ${v.hours} hours.`],
        button: { label: 'Verify email', href: v.link },
        reason: 'You got this email because it was used to sign up for Posmed. If that wasn\'t you, ignore it.',
      })
    : message(locale, to, 'Verifikasi email Posmed', {
        origin,
        heading: 'Verifikasi email kamu',
        paragraphs: [`Halo ${v.name}, pastikan ini email kamu supaya postingan yang dijadwalkan bisa tayang. Link berlaku ${v.hours} jam.`],
        button: { label: 'Verifikasi email', href: v.link },
        reason: 'Email ini dikirim karena alamatnya dipakai untuk mendaftar di Posmed. Kalau bukan kamu, abaikan saja.',
      })
}

export function inviteEmail(locale: Locale, to: string, v: { inviter: string, workspace: string, link: string, days: number }) {
  const origin = originOf(v.link)
  return locale === 'en'
    ? message(locale, to, `${v.inviter} invited you to ${v.workspace} on Posmed`, {
        origin,
        heading: `You're invited to ${v.workspace}`,
        paragraphs: [`${v.inviter} invited you to join the ${v.workspace} team on Posmed, to schedule videos together. The invitation expires in ${v.days} days.`],
        button: { label: 'Accept invitation', href: v.link },
        reason: 'If you weren\'t expecting this, ignore this email.',
      })
    : message(locale, to, `${v.inviter} mengundangmu ke ${v.workspace} di Posmed`, {
        origin,
        heading: `Kamu diundang ke tim ${v.workspace}`,
        paragraphs: [`${v.inviter} mengundangmu bergabung dengan tim ${v.workspace} di Posmed, untuk menjadwalkan video bersama. Undangan berlaku ${v.days} hari.`],
        button: { label: 'Terima undangan', href: v.link },
        reason: 'Kalau kamu tidak merasa diundang, abaikan email ini.',
      })
}

export function testEmail(locale: Locale, to: string, v: { provider: string, origin: string }) {
  return locale === 'en'
    ? message(locale, to, 'Posmed test email', {
        origin: v.origin,
        heading: 'Email is working',
        paragraphs: [`This email was sent through ${v.provider} from ${v.origin}.`, 'If it reached your inbox, password reset and email invitations are ready to use.'],
        button: null,
        reason: 'Sent from System status in Posmed.',
      })
    : message(locale, to, 'Email uji Posmed', {
        origin: v.origin,
        heading: 'Email sudah jalan',
        paragraphs: [`Email ini dikirim lewat ${v.provider} dari ${v.origin}.`, 'Kalau sampai di inbox, reset password dan undangan lewat email sudah siap dipakai.'],
        button: null,
        reason: 'Dikirim dari Status sistem di Posmed.',
      })
}

// Account notices from the instance admin: suspended (with the admin's reason), restored, and moved to another plan.
// origin is the app's address, the button goes back to it. The plan name comes from the edition, core doesn't name
// plans.
export function accountSuspendedEmail(locale: Locale, to: string, v: { name: string, reason: string, origin: string, contact: string }) {
  return locale === 'en'
    ? message(locale, to, 'Your Posmed account is suspended', {
        origin: v.origin,
        heading: 'Your account is suspended',
        paragraphs: [`Hi ${v.name}, your Posmed account was suspended. You can't sign in for now, and scheduled posts are on hold. They aren't deleted.`, `Reason: ${v.reason}`, `If you think this is a mistake, reply to ${v.contact}.`],
        button: null,
        reason: 'You get this email because you own a Posmed account.',
      })
    : message(locale, to, 'Akun Posmed-mu ditangguhkan', {
        origin: v.origin,
        heading: 'Akunmu ditangguhkan',
        paragraphs: [`Halo ${v.name}, akun Posmed-mu ditangguhkan. Untuk sementara kamu tidak bisa masuk, dan jadwal postingan ditahan. Jadwal tidak dihapus.`, `Alasan: ${v.reason}`, `Kalau menurutmu ini keliru, balas ke ${v.contact}.`],
        button: null,
        reason: 'Kamu menerima email ini karena memiliki akun Posmed.',
      })
}

export function accountRestoredEmail(locale: Locale, to: string, v: { name: string, origin: string }) {
  return locale === 'en'
    ? message(locale, to, 'Your Posmed account is active again', {
        origin: v.origin,
        heading: 'Your account is active again',
        paragraphs: [`Hi ${v.name}, your Posmed account was restored. You can sign in again, and held posts go out on their schedule. Posts whose time passed while on hold may need a new time.`],
        button: { label: 'Open Posmed', href: v.origin },
        reason: 'You get this email because you own a Posmed account.',
      })
    : message(locale, to, 'Akun Posmed-mu aktif lagi', {
        origin: v.origin,
        heading: 'Akunmu aktif lagi',
        paragraphs: [`Halo ${v.name}, akun Posmed-mu sudah dipulihkan. Kamu bisa masuk lagi, dan postingan yang ditahan jalan sesuai jadwal. Postingan yang waktunya lewat selama ditahan mungkin perlu dijadwalkan ulang.`],
        button: { label: 'Buka Posmed', href: v.origin },
        reason: 'Kamu menerima email ini karena memiliki akun Posmed.',
      })
}

export function planChangedEmail(locale: Locale, to: string, v: { name: string, plan: string, origin: string }) {
  return locale === 'en'
    ? message(locale, to, `Your Posmed plan is now ${v.plan}`, {
        origin: v.origin,
        heading: `Your plan is now ${v.plan}`,
        paragraphs: [`Hi ${v.name}, your Posmed account moved to the ${v.plan} plan. The new limits apply right away, you can see them on the dashboard.`],
        button: { label: 'Open dashboard', href: v.origin },
        reason: 'You get this email because you own a Posmed account.',
      })
    : message(locale, to, `Paket Posmed-mu sekarang ${v.plan}`, {
        origin: v.origin,
        heading: `Paketmu sekarang ${v.plan}`,
        paragraphs: [`Halo ${v.name}, akun Posmed-mu pindah ke paket ${v.plan}. Batas paket baru langsung berlaku, dan bisa dilihat di dashboard.`],
        button: { label: 'Buka dashboard', href: v.origin },
        reason: 'Kamu menerima email ini karena memiliki akun Posmed.',
      })
}
