// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, count, eq, isNull } from 'drizzle-orm'
import { apiKeys, brandChannels, brands, channels, contents, platformCredentials, storageConfigs } from '../db/schema'
import type { Db } from '../db/types'

// "Setup awal" steps for new users, read from real data so steps that are already done show as checked. On cloud,
// storage and platform apps are provided by Posmed, so those two steps are hidden
// and the wizard goes straight to "Hubungkan akun" then "Buat brand".

export type OnboardingStepKey = 'storage' | 'apps' | 'accounts' | 'brand' | 'video' | 'apiKey'
export interface OnboardingStep {
  key: OnboardingStepKey
  done: boolean
  // Optional steps don't count toward setup being complete.
  optional?: boolean
  // Supporting number for the text, for example how many accounts are connected.
  count?: number
  // Storage is filled in but hasn't passed the test.
  pending?: boolean
}

// managedApps: how many platform apps come from env, they count toward the apps step like a tested app.
export async function loadOnboarding(db: Db, workspaceId: string, edition: 'ce' | 'cloud' = 'ce', managedApps = 0) {
  const [storage] = await db.select({ status: storageConfigs.status }).from(storageConfigs).where(eq(storageConfigs.workspaceId, workspaceId)).limit(1)
  const [apps] = await db.select({ n: count() }).from(platformCredentials).where(and(eq(platformCredentials.workspaceId, workspaceId), eq(platformCredentials.status, 'ok')))
  const [accounts] = await db.select({ n: count() }).from(channels).where(and(eq(channels.workspaceId, workspaceId), eq(channels.status, 'active')))
  // A brand counts as ready once it has at least one account.
  const [brandReady] = await db.select({ n: count() }).from(brands).innerJoin(brandChannels, eq(brandChannels.brandId, brands.id)).where(eq(brands.workspaceId, workspaceId))
  const [videos] = await db.select({ n: count() }).from(contents).where(eq(contents.workspaceId, workspaceId))
  const [keys] = await db.select({ n: count() }).from(apiKeys).where(and(eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))

  const steps: OnboardingStep[] = [
    ...(edition === 'ce'
      ? [
          { key: 'storage' as const, done: storage?.status === 'ok', pending: !!storage && storage.status !== 'ok' },
          { key: 'apps' as const, done: (apps?.n ?? 0) + managedApps > 0, count: (apps?.n ?? 0) + managedApps },
        ]
      : []),
    { key: 'accounts', done: (accounts?.n ?? 0) > 0, count: accounts?.n ?? 0 },
    { key: 'brand', done: (brandReady?.n ?? 0) > 0 },
    { key: 'video', done: (videos?.n ?? 0) > 0 },
    { key: 'apiKey', done: (keys?.n ?? 0) > 0, optional: true },
  ]
  const required = steps.filter(s => !s.optional)
  return { steps, done: required.filter(s => s.done).length, total: required.length, complete: required.every(s => s.done) }
}
