// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { adapterResolver, manualChecker } from '../../publishing/adapters'
import { sweepManual } from '../../publishing/manual'
import { runPublishing } from '../../publishing/engine'
import { deliverNotifications } from '../../notifications/deliver'
import { cleanupNotifications } from '../../notifications/cleanup'
import { checkMetaTokens } from '../../publishing/meta-health'
import { remindReauth } from '../../publishing/reauth-deadline'
import { runRetention } from '../../publishing/retention'
import { collectYouTubeStats } from '../../publishing/stats'
import { fetchYouTubeChannels, fetchYouTubeStats } from '../../platforms/google'
import { checkYouTubeAccess, refreshYouTubeChannels, removeRevokedYouTube } from '../../publishing/youtube-data'
import { cleanupWebhookDeliveries, queueWebhookDeliveries, sendWebhookDeliveries } from '../../webhooks/deliver'

// Cover for Telegram notifications. Covers are already capped at 2 MB JPEG or PNG at upload, well under
// Telegram's 10 MB photo limit.
function coverReader(event: H3Event) {
  return async (workspaceId: string, path: string) => {
    const res = await (await workspaceStorage(event, workspaceId))?.get(path)
    return res ? new Blob([await res.arrayBuffer()], { type: path.endsWith('.png') ? 'image/png' : 'image/jpeg' }) : null
  }
}

// Per-minute task. On Workers it's run by a Cron Trigger (see [triggers] in wrangler.toml), on Docker by
// Nitro's scheduler in the same process. Nitro passes the Cloudflare bindings through context, so getDb()
// reads D1 from there just like during a normal request.
export default defineTask({
  meta: {
    name: 'posmed:tick',
    description: 'Pekerjaan terjadwal Posmed tiap menit',
  },
  async run({ context }) {
    await ensureDbReady()
    const event = { context } as unknown as H3Event
    const db = getDb(event)
    const now = Date.now()
    const result = await runScheduler(db)
    // Each step is wrapped on its own: a failure in one step mustn't stop the next.
    const step = <T>(name: string, fn: () => Promise<T>) => fn().catch((err) => {
      console.error(`[posmed] ${name} gagal`, err instanceof Error ? err.message : err)
      return null
    })
    const publishing = await step('runPublishing', () => runPublishing(db, { adapterFor: adapterResolver(event), holdUnverified: !!emailConfig(event) }))
    // TikTok inbox: reminders, expiry, and checking whether it's been posted. Runs before notifications are sent, so
    // a freshly created reminder goes out in the same tick.
    const manual = await step('sweepManual', () => sweepManual(db, { now, check: manualChecker(event) }))
    const notifications = await step('deliverNotifications', () => deliverNotifications(db, { encryptionKey: encryptionKey(event), origin: safeOrigin(event), cover: coverReader(event) }))
    // Outgoing webhooks: new notifications become deliveries, then due deliveries are sent.
    const webhooks = await step('webhooks', async () => {
      const queued = await queueWebhookDeliveries(db, now)
      return { queued, ...await sendWebhookDeliveries(db, { encryptionKey: encryptionKey(event), now, allowPrivate: readEnv(event, 'POSMED_WEBHOOK_ALLOW_PRIVATE') === '1' }) }
    })
    // Cleaning up old notifications, logs and webhook history once an hour is enough.
    if (new Date(now).getUTCMinutes() === 7) {
      await step('cleanupNotifications', () => cleanupNotifications(db, now))
      await step('cleanupWebhookDeliveries', () => cleanupWebhookDeliveries(db, now))
    }
    // Facebook and Instagram tokens are checked once a week per account. The check runs hourly but only
    // picks accounts that haven't been checked for a week.
    // Reconnect reminders before a token expires, once an hour is enough.
    if (new Date(now).getUTCMinutes() === 37) await step('remindReauth', () => remindReauth(db, now))
    if (new Date(now).getUTCMinutes() === 23) await step('checkMetaTokens', () => checkMetaTokens(db, { now, encryptionKey: encryptionKey(event), appFor: async (workspaceId, platform) => {
      const cred = await loadCredential(event, workspaceId, platform)
      return cred ? { appId: cred.clientId, appSecret: await credentialSecret(event, cred) } : null
    } }))
    // YouTube views, likes, and comments every 10 minutes, each post only when it's due (see collectYouTubeStats).
    if (new Date(now).getUTCMinutes() % 10 === 3) await step('collectYouTubeStats', () => collectYouTubeStats(db, { now, token: channel => youtubeAccessToken(event, channel), fetchStats: fetchYouTubeStats }))
    // YouTube channel names and avatars, refreshed before they are 30 days old (YouTube developer policies).
    // Revoked YouTube access: checked once a day, and the data removed within 7 days (YouTube developer policies).
    if (new Date(now).getUTCHours() === 20 && new Date(now).getUTCMinutes() === 13) await step('checkYouTubeAccess', () => checkYouTubeAccess(db, { now, token: channel => youtubeAccessToken(event, channel) }))
    if (new Date(now).getUTCMinutes() === 17) await step('removeRevokedYouTube', () => removeRevokedYouTube(db, now))
    if (new Date(now).getUTCMinutes() === 53) await step('refreshYouTubeChannels', () => refreshYouTubeChannels(db, { now, token: channel => youtubeAccessToken(event, channel), fetchChannels: fetchYouTubeChannels }))
    // Video retention once an hour is enough, a little at a time.
    if (new Date(now).getUTCMinutes() === 47) await step('runRetention', () => runRetention(db, fileRemover(event), now))
    const uploads = await cleanupExpiredUploads(event)
    // Heartbeat for whoever watches the instance (the cloud console): when the last tick ran and how long it took.
    await step('heartbeat', () => saveSetting(db, WORKER_HEARTBEAT_KEY, { at: now, ms: Date.now() - now }, null, Date.now()))
    return { result: { ...result, publishing, manual, notifications, webhooks, uploads } }
  },
})

// On Docker without POSMED_PUBLIC_URL the origin isn't known inside the task, so links in messages are left out.
function safeOrigin(event: H3Event): string | null {
  try {
    return publicOrigin(event)
  }
  catch {
    return null
  }
}
