// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { platformCredentials } from '../db/schema'
import { testGoogleCredentials } from '../platforms/google'
import { testMetaCredentials } from '../platforms/meta'
import { testThreadsCredentials } from '../platforms/threads'
import { testTiktokCredentials, TIKTOK_MODES, type TiktokMode } from '../platforms/tiktok'
import type { CredentialTestResult } from '../platforms/types'

// Platform apps owned by the CE installer. One app per platform per workspace, secrets encrypted.
// Threads is separate from Meta because it has its own App ID and secret.
// Facebook and Instagram are separate: each has its own login Terpadu configuration, and the Instagram
// configuration can log in with Instagram without a Page. Both may use the same Meta app.
export const APP_PLATFORMS = ['google', 'facebook', 'instagram', 'threads', 'tiktok'] as const
export type AppPlatform = (typeof APP_PLATFORMS)[number]
export type CredentialRow = typeof platformCredentials.$inferSelect

export function validAppPlatform(value: unknown): AppPlatform | null {
  return (APP_PLATFORMS as readonly string[]).includes(String(value)) ? value as AppPlatform : null
}

// One callback URL for every platform. What tells them apart is the client ID and secret used to exchange the code.
export function oauthRedirectUri(event: H3Event): string {
  return `${publicOrigin(event)}/api/oauth/callback`
}

// Apps owned by the installer instead of each team. When a platform has one, every workspace uses that app and can't
// save its own for it. Two sources, checked in this order: one an edition registers (the cloud keeps Posmed's apps in
// a table edited from its console, see registerAppSource), then env. A CE installer can use env to share one app
// across all teams.
//   POSMED_APP_GOOGLE_ID, POSMED_APP_GOOGLE_SECRET
//   POSMED_APP_FACEBOOK_ID, POSMED_APP_FACEBOOK_SECRET, POSMED_APP_FACEBOOK_CONFIG_ID
//   POSMED_APP_INSTAGRAM_ID, POSMED_APP_INSTAGRAM_SECRET, POSMED_APP_INSTAGRAM_CONFIG_ID
//   POSMED_APP_THREADS_ID, POSMED_APP_THREADS_SECRET
//   POSMED_APP_TIKTOK_ID, POSMED_APP_TIKTOK_SECRET, POSMED_APP_TIKTOK_MODE (direct or inbox, default direct)
// The row it returns isn't stored anywhere. Its id starts with "instance:". An app from env has an empty
// clientSecretEnc and credentialSecret() reads the secret from env, an app from a registered source carries its
// secret encrypted with ENCRYPTION_KEY like any stored secret.
export type EnvReader = (name: string) => string | undefined
const INSTANCE_PREFIX = 'instance:'
const envName = (platform: AppPlatform, key: string) => `POSMED_APP_${platform.toUpperCase()}_${key}`

export function instanceCredential(env: EnvReader, workspaceId: string, platform: AppPlatform): CredentialRow | null {
  const clientId = env(envName(platform, 'ID'))
  if (!clientId || !env(envName(platform, 'SECRET'))) return null
  const configId = env(envName(platform, 'CONFIG_ID'))
  const mode = env(envName(platform, 'MODE'))
  const extra = { ...(configId ? { configId } : {}), ...(platform === 'tiktok' && (TIKTOK_MODES as readonly string[]).includes(mode ?? '') ? { tiktokMode: mode } : {}) }
  return { id: `${INSTANCE_PREFIX}${platform}`, workspaceId, platform, clientId, clientSecretEnc: '', extraJson: JSON.stringify(extra), status: 'ok', lastError: null, verifiedAt: null, createdAt: 0, updatedAt: 0 }
}

export const isInstanceCredential = (row: CredentialRow) => row.id.startsWith(INSTANCE_PREFIX)

// An app from an edition's own store. clientSecretEnc is encrypted with ENCRYPTION_KEY.
// testers: while an app waits for the platform's review, only these emails (lowercase) see it and can connect
// accounts with it. null or missing means everyone.
export interface SourcedApp { clientId: string, clientSecretEnc: string, configId?: string | null, tiktokMode?: TiktokMode | null, testers?: string[] | null }
export type AppSource = (event: H3Event, platform: AppPlatform) => Promise<SourcedApp | null>
let appSource: AppSource | null = null

export function registerAppSource(source: AppSource | null) {
  appSource = source
}

// True when an edition (the cloud) supplies the apps. Its quota then belongs to the edition, not to any one team.
export const hasAppSource = () => !!appSource

// The installer's app for a platform, from the registered source first, then env. Null when teams bring their own.
export async function managedCredential(event: H3Event, workspaceId: string, platform: AppPlatform): Promise<CredentialRow | null> {
  const sourced = appSource ? await appSource(event, platform) : null
  if (sourced) {
    const extra = { ...(sourced.configId ? { configId: sourced.configId } : {}), ...(platform === 'tiktok' && sourced.tiktokMode ? { tiktokMode: sourced.tiktokMode } : {}) }
    return { id: `${INSTANCE_PREFIX}${platform}`, workspaceId, platform, clientId: sourced.clientId, clientSecretEnc: sourced.clientSecretEnc, extraJson: JSON.stringify(extra), status: 'ok', lastError: null, verifiedAt: null, createdAt: 0, updatedAt: 0 }
  }
  return instanceCredential(name => readEnv(event, name), workspaceId, platform)
}

// Platforms whose app is managed by the installer, for pages that list apps without loading each one.
export async function managedPlatforms(event: H3Event): Promise<AppPlatform[]> {
  const found = await Promise.all(APP_PLATFORMS.map(async p => (await managedCredential(event, '', p)) ? p : null))
  return found.filter((p): p is AppPlatform => !!p)
}

// The app a user may connect accounts with. Same as loadCredential, except an app the edition has limited to testers
// is null for everyone else, so the Connect button doesn't show for them and connecting is refused. Accounts already
// connected keep publishing.
export async function loadCredentialFor(event: H3Event, workspaceId: string, platform: AppPlatform, email: string): Promise<CredentialRow | null> {
  const testers = appSource ? (await appSource(event, platform))?.testers : null
  if (testers && !testers.includes(email.toLowerCase())) return null
  return loadCredential(event, workspaceId, platform)
}

export async function loadCredential(event: H3Event, workspaceId: string, platform: AppPlatform): Promise<CredentialRow | null> {
  const managed = await managedCredential(event, workspaceId, platform)
  if (managed) return managed
  const [row] = await getDb(event).select().from(platformCredentials)
    .where(and(eq(platformCredentials.workspaceId, workspaceId), eq(platformCredentials.platform, platform))).limit(1)
  return row ?? null
}

export async function credentialSecret(event: H3Event, row: CredentialRow): Promise<string> {
  if (isInstanceCredential(row) && !row.clientSecretEnc) return readEnv(event, envName(row.platform, 'SECRET')) ?? ''
  return decryptSecret(row.clientSecretEnc, encryptionKey(event))
}

// Extra per-platform settings in extra_json. Meta needs the config_id from Facebook Login for Business,
// because login Terpadu uses that configuration instead of a scope list.
// configId: Facebook Login for Business configuration (Meta). tiktokMode: Direct Post or inbox (TikTok).
export interface CredentialExtra { configId?: string, tiktokMode?: TiktokMode }
export const isMetaApp = (p: string): p is 'facebook' | 'instagram' => p === 'facebook' || p === 'instagram'
export function credentialExtra(row: CredentialRow | null): CredentialExtra {
  if (!row?.extraJson) return {}
  try {
    const v = JSON.parse(row.extraJson) as Record<string, unknown>
    return {
      ...(typeof v.configId === 'string' ? { configId: v.configId } : {}),
      ...((TIKTOK_MODES as readonly unknown[]).includes(v.tiktokMode) ? { tiktokMode: v.tiktokMode as TiktokMode } : {}),
    }
  }
  catch {
    return {}
  }
}
export const validMetaConfigId = (value: string) => /^\d{5,30}$/.test(value)

// Direct Post is the main path, inbox only if the installer picks it.
export function tiktokMode(row: CredentialRow | null): TiktokMode {
  return credentialExtra(row).tiktokMode ?? 'direct'
}

// TikTok targets need a privacy choice when this workspace's app uses Direct Post.
export async function tiktokDirect(event: H3Event, workspaceId: string): Promise<boolean> {
  const cred = await loadCredential(event, workspaceId, 'tiktok')
  return !!cred && tiktokMode(cred) === 'direct'
}

export function publicCredential(row: CredentialRow | null) {
  if (!row) return null
  return { managed: isInstanceCredential(row), clientId: row.clientId, hasSecret: true, configId: credentialExtra(row).configId ?? null, tiktokMode: row.platform === 'tiktok' ? tiktokMode(row) : null, status: row.status, lastError: row.lastError, verifiedAt: row.verifiedAt }
}

export async function testCredential(event: H3Event, row: CredentialRow): Promise<CredentialTestResult> {
  const secret = await credentialSecret(event, row)
  if (row.platform === 'google') return testGoogleCredentials(row.clientId, secret, oauthRedirectUri(event))
  if (row.platform === 'facebook' || row.platform === 'instagram') return testMetaCredentials(row.clientId, secret)
  if (row.platform === 'threads') return testThreadsCredentials(row.clientId, secret)
  return testTiktokCredentials(row.clientId, secret)
}
