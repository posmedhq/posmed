// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { googleAuthUrl } from '../../../platforms/google'

// Start connecting a YouTube channel: creates the state and PKCE, then returns the Google consent page URL.
// It's a POST so the origin check applies, and other pages can't start this flow on the user's behalf.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const cred = await loadCredentialFor(event, ctx.workspace.id, 'google', ctx.user.email)
  if (!cred) throw apiError(409, 'platform_not_configured')
  const { state, codeChallenge } = await createOAuthState(event, { workspaceId: ctx.workspace.id, userId: ctx.user.id, platform: 'youtube', redirectTo: '/accounts' })
  return { url: googleAuthUrl({ clientId: cred.clientId, redirectUri: oauthRedirectUri(event), state, codeChallenge }) }
})
