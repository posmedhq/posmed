// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { platformCredentials } from '../../../db/schema'
import { TIKTOK_MODES } from '../../../platforms/tiktok'

// Saves the platform app's client ID and secret. An empty secret means keep the current one.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const platform = validAppPlatform(getRouterParam(event, 'platform'))
  if (!platform) throw apiError(404, 'not_found')
  if (await managedCredential(event, ctx.workspace.id, platform)) throw apiError(409, 'platform_managed')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const clientId = typeof body.clientId === 'string' ? body.clientId.trim().slice(0, 256) : ''
  const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim().slice(0, 512) : ''
  const configId = typeof body.configId === 'string' ? body.configId.trim() : ''
  const mode = body.tiktokMode ?? 'direct'
  const existing = await loadCredential(event, ctx.workspace.id, platform)
  const fields: Record<string, string> = {}
  if (!clientId || /\s/.test(clientId)) fields.clientId = 'required'
  if (!clientSecret && !existing) fields.clientSecret = 'required'
  // Meta: the Facebook Login for Business config_id is required, without it accounts can't be connected.
  if (isMetaApp(platform)) {
    if (!configId) fields.configId = 'required'
    else if (!validMetaConfigId(configId)) fields.configId = 'invalid_config_id'
  }
  if (platform === 'tiktok' && !(TIKTOK_MODES as readonly unknown[]).includes(mode)) fields.tiktokMode = 'invalid'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  const now = Date.now()
  const clientSecretEnc = clientSecret ? await encryptSecret(clientSecret, encryptionKey(event)) : existing!.clientSecretEnc
  const extraJson = isMetaApp(platform)
    ? JSON.stringify({ configId })
    : platform === 'tiktok' ? JSON.stringify({ tiktokMode: mode }) : existing?.extraJson ?? null
  const values = { clientId, clientSecretEnc, extraJson, status: 'untested' as const, lastError: null, verifiedAt: null, updatedAt: now }
  await getDb(event).insert(platformCredentials).values({ id: ulid(now), workspaceId: ctx.workspace.id, platform, createdAt: now, ...values })
    .onConflictDoUpdate({ target: [platformCredentials.workspaceId, platformCredentials.platform], set: values })
  return { app: publicCredential(await loadCredential(event, ctx.workspace.id, platform)) }
})
