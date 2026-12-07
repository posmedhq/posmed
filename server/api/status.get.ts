// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { systemSettings } from '../db/schema'
import { loadSystemStatus } from '../publishing/system-status'
import { youtubeDailyLimit } from '../publishing/adapters'
import { youtubeUsage } from '../publishing/quota'

// System status for the "Status sistem" page: scheduler, queue, storage, platforms, Telegram, and YouTube quota.
// An edition that runs the infrastructure for its customers (the cloud) hides this page from them, the status of
// shared storage, quota and cron is the operator's to watch, so the API answers 404 there too.
export default defineEventHandler(async (event) => {
  if (useAppConfig().posmed.menu.more.status?.hidden) throw apiError(404, 'not_found')
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const now = Date.now()
  const google = await loadCredential(event, ctx.workspace.id, 'google')
  const youtubeQuota = google ? { ...await youtubeUsage(db, google.clientId, now), limit: youtubeDailyLimit(event) } : null
  const pooled = !!storagePool() && !await loadStorageRow(event, ctx.workspace.id)
  const status = await loadSystemStatus(db, ctx.workspace.id, now, await managedPlatforms(event), pooled)
  // System email is configured via env. The last send attempt (test email, invite, password reset) says whether it works.
  const email = emailConfig(event)
  const [row] = email ? await db.select({ value: systemSettings.valueJson }).from(systemSettings).where(eq(systemSettings.key, EMAIL_LAST_ATTEMPT)).limit(1) : []
  const attempt = row?.value ? JSON.parse(row.value) as EmailAttempt : null
  // An attempt through a different provider says nothing about the current setup.
  const last = attempt && attempt.provider === email?.provider ? attempt : null
  status.components.push(!email
    ? { key: 'email', tone: 'off', checkedAt: null, note: 'emailNotSet' }
    : last && !last.ok
      ? { key: 'email', tone: 'warn', checkedAt: last.at, note: 'emailLastFailed', params: { provider: email.provider, error: last.error ?? '' } }
      : { key: 'email', tone: 'ok', checkedAt: last?.at ?? null, note: last ? 'emailSent' : 'emailSet', params: { provider: email.provider } })
  // A failing email turns an all-clear summary into a warning, like any other component.
  const overall = status.overall === 'ok' && status.components.some(c => c.key === 'email' && c.tone === 'warn') ? 'warn' : status.overall
  return { ...status, overall, youtubeQuota, now }
})
