// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadDashboard } from '../publishing/dashboard'
import { youtubeDailyLimit } from '../publishing/adapters'
import { youtubeUsage } from '../publishing/quota'
import { planUsage } from '../publishing/plan-quota'

// "Beranda" data, plus today's YouTube upload quota usage. Left out when an edition supplies the Google app (the
// cloud): that quota is spread over every team, so it means nothing to one team and the cloud console shows it.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const db = getDb(event)
  const now = Date.now()
  const google = await loadCredential(event, ctx.workspace.id, 'google')
  const youtubeQuota = google && !(hasAppSource() && isInstanceCredential(google)) ? { ...await youtubeUsage(db, google.clientId, now), limit: youtubeDailyLimit(event) } : null
  return { ...await loadDashboard(db, ctx.workspace.id, now), youtubeQuota, plan: await planUsage(db, ctx.workspace.id, now) }
})
