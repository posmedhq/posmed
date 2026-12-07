// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { tiktokAuthUrl } from '../../../platforms/tiktok'

// Start connecting a TikTok account. Scopes follow the app mode: Direct Post asks for video.publish.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const cred = await loadCredentialFor(event, ctx.workspace.id, 'tiktok', ctx.user.email)
  if (!cred) throw apiError(409, 'platform_not_configured')
  const { state, codeChallenge } = await createOAuthState(event, { workspaceId: ctx.workspace.id, userId: ctx.user.id, platform: 'tiktok', redirectTo: '/accounts', challenge: 'hex' })
  return { url: tiktokAuthUrl({ clientKey: cred.clientId, redirectUri: oauthRedirectUri(event), state, codeChallenge, mode: tiktokMode(cred) }) }
})
