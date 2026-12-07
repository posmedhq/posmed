// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, count, desc, eq, gte, inArray, sql, sum } from 'drizzle-orm'
import { channels, jobs, platformCredentials, storageConfigs, systemLogs, systemSettings, targets, uploads, workspaceIntegrations } from '../db/schema'
import type { Db } from '../db/types'

// System status for CE installers: scheduler, queue, database, storage, platforms and Telegram, each with a
// tone of ok, warn, bad or off (not configured). Everything is read from existing data without calling any
// platform, so the page is fast and safe to open at any time.

export type Tone = 'ok' | 'warn' | 'bad' | 'off'
const MINUTE = 60_000
// Cron runs every minute. More than 3 minutes without a run means the scheduler has stopped.
const SCHEDULER_STALE_MS = 3 * MINUTE
// Queued jobs more than 5 minutes past their time count as late.
const LATE_MS = 5 * MINUTE
const PLATFORMS = ['youtube', 'instagram', 'facebook', 'tiktok'] as const
const APP_OF: Record<(typeof PLATFORMS)[number], string> = { youtube: 'google', instagram: 'instagram', facebook: 'facebook', tiktok: 'tiktok' }

export interface ComponentStatus {
  key: string
  tone: Tone
  checkedAt: number | null
  // Detail code for i18n in the browser, plus its supporting number or text.
  note: string
  params?: Record<string, string | number>
  link?: string
}

// managed: platforms whose app the installer manages (see managedCredential), counted as working apps.
// pooled: the workspace has no storage of its own and uses the edition's pool storage.
export async function loadSystemStatus(db: Db, workspaceId: string, now = Date.now(), managed: readonly string[] = [], pooled = false) {
  const started = Date.now()
  const [setting] = await db.select({ value: systemSettings.valueJson }).from(systemSettings).where(eq(systemSettings.key, 'scheduler.last_run_at')).limit(1)
  const dbLatency = Date.now() - started
  const lastRunAt = setting?.value ? Number(JSON.parse(setting.value)) : null

  const jobRows = await db.select({ state: jobs.state, late: sql<number>`${jobs.runAt} < ${now - LATE_MS}`, n: count() }).from(jobs)
    .innerJoin(targets, eq(targets.id, jobs.targetId))
    .where(and(eq(targets.workspaceId, workspaceId), inArray(jobs.state, ['queued', 'running'])))
    .groupBy(jobs.state, sql`${jobs.runAt} < ${now - LATE_MS}`)
  const queue = { running: 0, waiting: 0, late: 0 }
  for (const r of jobRows) {
    if (r.state === 'running') queue.running += r.n
    else if (Number(r.late)) queue.late += r.n
    else queue.waiting += r.n
  }

  const [storage] = await db.select().from(storageConfigs).where(eq(storageConfigs.workspaceId, workspaceId)).limit(1)
  const [files] = await db.select({ n: count(), bytes: sum(uploads.sizeBytes) }).from(uploads).where(and(eq(uploads.workspaceId, workspaceId), eq(uploads.status, 'ready')))

  const channelRows = await db.select({ platform: channels.platform, status: channels.status, n: count() }).from(channels)
    .where(eq(channels.workspaceId, workspaceId)).groupBy(channels.platform, channels.status)
  const apps = [
    ...managed.map(platform => ({ platform, status: 'ok' as const })),
    ...await db.select({ platform: platformCredentials.platform, status: platformCredentials.status }).from(platformCredentials)
      .where(eq(platformCredentials.workspaceId, workspaceId)),
  ]
  // Last publish result per platform from the past 30 days of Riwayat sistem.
  const logs = await db.select({ code: systemLogs.code, dataJson: systemLogs.dataJson, createdAt: systemLogs.createdAt }).from(systemLogs)
    .where(and(eq(systemLogs.workspaceId, workspaceId), inArray(systemLogs.code, ['publish_ok', 'publish_failed']), gte(systemLogs.createdAt, now - 30 * 24 * 60 * MINUTE)))
    .orderBy(desc(systemLogs.createdAt)).limit(300)
  const [telegram] = await db.select().from(workspaceIntegrations)
    .where(and(eq(workspaceIntegrations.workspaceId, workspaceId), eq(workspaceIntegrations.kind, 'telegram'))).limit(1)

  const components: ComponentStatus[] = []
  const schedulerOk = lastRunAt !== null && now - lastRunAt <= SCHEDULER_STALE_MS
  components.push({ key: 'scheduler', tone: lastRunAt === null ? 'bad' : schedulerOk ? 'ok' : 'bad', checkedAt: lastRunAt, note: lastRunAt === null ? 'never' : schedulerOk ? 'everyMinute' : 'stopped' })
  components.push({ key: 'database', tone: 'ok', checkedAt: now, note: 'latency', params: { ms: dbLatency } })
  components.push(storage
    ? { key: 'storage', tone: storage.status === 'ok' ? 'ok' : storage.status === 'error' ? 'bad' : 'warn', checkedAt: storage.verifiedAt, note: storage.status === 'error' ? 'error' : storage.status === 'ok' ? 'tested' : 'untested', params: { driver: storage.driver, ...(storage.lastError ? { error: storage.lastError } : {}) }, link: '/settings/storage' }
    : pooled
      ? { key: 'storage', tone: 'ok', checkedAt: null, note: 'pool', link: '/settings/storage' }
      : { key: 'storage', tone: 'bad', checkedAt: null, note: 'notSet', link: '/settings/storage' })

  for (const p of PLATFORMS) {
    const rows = channelRows.filter(r => r.platform === p)
    const total = rows.reduce((a, r) => a + r.n, 0)
    const broken = rows.filter(r => r.status !== 'active').reduce((a, r) => a + r.n, 0)
    const app = apps.find(a => a.platform === APP_OF[p])
    const last = logs.find(l => (JSON.parse(l.dataJson ?? '{}') as { platform?: string }).platform === p)
    if (!app && !total) {
      components.push({ key: p, tone: 'off', checkedAt: null, note: 'notSet', link: '/settings/platforms' })
      continue
    }
    if (broken) {
      components.push({ key: p, tone: 'bad', checkedAt: last?.createdAt ?? null, note: 'reauth', params: { n: broken }, link: '/accounts' })
      continue
    }
    if (last?.code === 'publish_failed') {
      components.push({ key: p, tone: 'warn', checkedAt: last.createdAt, note: 'lastFailed', params: { error: (JSON.parse(last.dataJson ?? '{}') as { error?: string }).error ?? '' } })
      continue
    }
    components.push({ key: p, tone: 'ok', checkedAt: last?.createdAt ?? null, note: last ? 'lastOk' : total ? 'noPostYet' : 'noAccount', params: { n: total }, ...(total ? {} : { link: '/accounts' }) })
  }

  components.push(telegram
    ? { key: 'telegram', tone: telegram.status === 'error' ? 'bad' : telegram.status === 'ok' ? 'ok' : 'warn', checkedAt: telegram.verifiedAt, note: telegram.status === 'error' ? 'error' : telegram.status === 'ok' ? 'telegramTested' : 'telegramUntested', params: telegram.lastError ? { error: telegram.lastError } : {}, link: '/settings/notifications' }
    : { key: 'telegram', tone: 'off', checkedAt: null, note: 'notSet', link: '/settings/notifications' })

  const overall: Tone = components.some(c => c.tone === 'bad') ? 'bad' : components.some(c => c.tone === 'warn') || queue.late ? 'warn' : 'ok'
  return {
    overall,
    scheduler: { lastRunAt },
    queue,
    storage: { driver: storage?.driver ?? null, files: files?.n ?? 0, bytes: Number(files?.bytes ?? 0) },
    components,
  }
}
