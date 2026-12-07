// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { exchangeGoogleCode, fetchYouTubeChannels } from '../../platforms/google'
import { exchangeMetaCode, fetchMetaAccounts, inspectMetaToken } from '../../platforms/meta'
import { exchangeTiktokCode, fetchTiktokProfile, queryCreatorInfo } from '../../platforms/tiktok'

// One callback for every platform. The state decides the platform, workspace, and the user who started it.
// The result always redirects to the "Akun sosmed" page with a result code, so the message is translated in the app.
//
// Core only keeps an account unique within a workspace. An edition may make it unique across the whole instance (the
// cloud does, so signing up again with another email can't stretch one account's quota). Saving then fails with a
// unique violation, reported as "taken" without saying which team has it. When a login brings several accounts,
// the ones that are free are still saved.
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const back = (target: string, result: string) => sendRedirect(event, `${target}${target.includes('?') ? '&' : '?'}oauth=${result}`)
  const row = await consumeOAuthState(event, String(query.state ?? ''))
  if (!row) return back('/accounts', 'expired')
  const target = safeRedirect(row.redirectTo)

  // The user finishing the consent must be the one who started it, so nobody else can use the callback link.
  const auth = await getAuth(event)
  if (!auth || auth.user.id !== row.userId) return back(target, 'wrong_user')
  if (query.error) return back(target, query.error === 'access_denied' ? 'denied' : 'failed')
  if (row.platform === 'facebook' || row.platform === 'instagram') return back(target, await connectMeta(event, row, String(query.code ?? ''), row.platform))
  if (row.platform === 'tiktok') return back(target, await connectTiktok(event, row, String(query.code ?? '')))
  if (row.platform !== 'youtube') return back(target, 'failed')

  const cred = await loadCredential(event, row.workspaceId, 'google')
  if (!cred) return back(target, 'platform_missing')
  try {
    const tokens = await exchangeGoogleCode({ clientId: cred.clientId, clientSecret: await credentialSecret(event, cred), redirectUri: oauthRedirectUri(event), code: String(query.code ?? ''), codeVerifier: row.codeVerifier ?? '' })
    if (!tokens.scope.includes('auth/youtube')) return back(target, 'scope_missing')
    const found = await fetchYouTubeChannels(tokens.accessToken)
    if (!found.length) return back(target, 'no_channel')
    const saved = await saveEachChannel(found, channel => saveYouTubeChannel(event, { workspaceId: row.workspaceId, userId: row.userId, clientId: cred.clientId, channel, tokens }))
    return back(target, saved)
  }
  catch (err) {
    console.error('[posmed] OAuth YouTube gagal', err instanceof Error ? err.message : err)
    return back(target, 'failed')
  }
})

// Meta: long-lived user token, permissions and assets from debug_token, then the Page and Instagram account are
// saved. Only the platform account being connected is saved, so "Hubungkan Instagram" doesn't also add a Page.
async function connectMeta(event: H3Event, row: { workspaceId: string, userId: string }, code: string, only: 'facebook' | 'instagram'): Promise<string> {
  const cred = await loadCredential(event, row.workspaceId, only)
  if (!cred) return 'platform_missing'
  try {
    const appSecret = await credentialSecret(event, cred)
    const userToken = await exchangeMetaCode({ appId: cred.clientId, appSecret, redirectUri: oauthRedirectUri(event), code })
    const grant = await inspectMetaToken({ appId: cred.clientId, appSecret, token: userToken.accessToken })
    if (!grant.scopes.includes(only === 'instagram' ? 'instagram_content_publish' : 'pages_manage_posts')) return 'meta_scope_missing'
    const accounts = (await fetchMetaAccounts(userToken.accessToken, grant)).filter(a => a.platform === only)
    if (!accounts.length) return 'meta_no_account'
    return await saveEachChannel(accounts, account => saveMetaAccounts(event, { workspaceId: row.workspaceId, userId: row.userId, appId: cred.clientId, accounts: [account], grant, userToken }))
  }
  catch (err) {
    console.error('[posmed] OAuth Meta gagal', err instanceof Error ? err.message : err)
    return 'failed'
  }
}

// TikTok: one login, one account. Direct Post mode needs video.publish, inbox only needs video.upload. The username
// comes from creator_info (needs video.publish), otherwise the display name is enough.
async function connectTiktok(event: H3Event, row: { workspaceId: string, userId: string, codeVerifier: string | null }, code: string): Promise<string> {
  const cred = await loadCredential(event, row.workspaceId, 'tiktok')
  if (!cred) return 'platform_missing'
  try {
    const tokens = await exchangeTiktokCode({ clientKey: cred.clientId, clientSecret: await credentialSecret(event, cred), redirectUri: oauthRedirectUri(event), code, codeVerifier: row.codeVerifier ?? '' })
    const scopes = tokens.scope.split(',')
    if (!scopes.includes(tiktokMode(cred) === 'direct' ? 'video.publish' : 'video.upload')) return 'scope_missing'
    const profile = await fetchTiktokProfile(tokens.accessToken)
    const creator = scopes.includes('video.publish') ? await queryCreatorInfo(tokens.accessToken).catch(() => null) : null
    const account = { openId: tokens.openId || profile.openId, name: creator?.nickname ?? profile.displayName, handle: creator?.username ? `@${creator.username}` : null, avatarUrl: creator?.avatarUrl ?? profile.avatarUrl }
    return await saveEachChannel([account], a => saveTiktokChannel(event, { workspaceId: row.workspaceId, userId: row.userId, clientKey: cred.clientId, account: a, tokens }))
  }
  catch (err) {
    console.error('[posmed] OAuth TikTok gagal', err instanceof Error ? err.message : err)
    return 'failed'
  }
}
