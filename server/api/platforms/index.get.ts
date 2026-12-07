// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { youtubeDailyLimit } from '../../publishing/adapters'
import { youtubeUsage } from '../../publishing/quota'

// The team's platform apps for "Pengaturan › Platform", without secrets, plus the redirect URIs to register. An app
// limited to testers shows as missing for everyone else.
// The Google app also carries today's YouTube upload quota usage (counted by Posmed, resets 00:00 Pacific).
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const entries = await Promise.all(APP_PLATFORMS.map(async p => [p, publicCredential(await loadCredentialFor(event, ctx.workspace.id, p, ctx.user.email))] as const))
  const apps = Object.fromEntries(entries)
  const google = apps.google as { clientId: string } | null
  const youtubeQuota = google
    ? { ...await youtubeUsage(getDb(event), google.clientId, Date.now()), limit: youtubeDailyLimit(event) }
    : null
  return { redirectUri: oauthRedirectUri(event), apps, youtubeQuota }
})
