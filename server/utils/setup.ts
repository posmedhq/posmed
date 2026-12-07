// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { users } from '../db/schema'

// Setup is only open while there are no accounts at all. Always checked on the server, not in the UI.
// Editions without an owner account (the cloud) turn setup off in runtimeConfig.accounts.setup.
export async function setupRequired(event: H3Event): Promise<boolean> {
  if (!useRuntimeConfig(event).accounts?.setup) return false
  const rows = await getDb(event).select({ id: users.id }).from(users).limit(1)
  return rows.length === 0
}

// Plan for a new account, from runtimeConfig.accounts.plan: ce in the Community Edition, the free plan in the cloud.
export function newAccountPlan(event: H3Event): 'free' | 'creator' | 'team' | 'ce' {
  const plan = useRuntimeConfig(event).accounts?.plan
  return plan === 'free' || plan === 'creator' || plan === 'team' ? plan : 'ce'
}
