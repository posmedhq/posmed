// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { metaAuthUrl } from '../../../platforms/meta'

// Start connecting a Meta account. target facebook uses the Facebook app (Page), instagram uses the Instagram app,
// whose configuration can log in with Instagram without a Page. The permission list lives in the unified login
// configuration.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<{ target?: string }>(event).catch(() => null)
  const target = body?.target === 'instagram' ? 'instagram' : 'facebook'
  const cred = await loadCredentialFor(event, ctx.workspace.id, target, ctx.user.email)
  const configId = credentialExtra(cred).configId
  if (!cred || !configId) throw apiError(409, 'platform_not_configured')
  const { state } = await createOAuthState(event, { workspaceId: ctx.workspace.id, userId: ctx.user.id, platform: target, redirectTo: '/accounts' })
  return { url: metaAuthUrl({ appId: cred.clientId, configId, redirectUri: oauthRedirectUri(event), state }) }
})
