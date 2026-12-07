// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { platformCredentials } from '../../../db/schema'

// Connection test: checks the platform recognizes the client ID and secret, without logging into a social account.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const platform = validAppPlatform(getRouterParam(event, 'platform'))
  if (!platform) throw apiError(404, 'not_found')
  if (await managedCredential(event, ctx.workspace.id, platform)) throw apiError(409, 'platform_managed')
  const row = await loadCredential(event, ctx.workspace.id, platform)
  if (!row) throw apiError(409, 'platform_not_configured')
  const result = await testCredential(event, row)
  await getDb(event).update(platformCredentials)
    .set(result.ok ? { status: 'ok', lastError: null, verifiedAt: Date.now() } : { status: 'error', lastError: `${result.reason}: ${result.detail}`.slice(0, 300), verifiedAt: null })
    .where(eq(platformCredentials.id, row.id))
  return result
})
