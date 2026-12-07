// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { loadOnboarding } from '../publishing/onboarding'

// "Setup awal" steps for the active workspace. The edition decides whether the storage and app steps are included.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  return await loadOnboarding(getDb(event), ctx.workspace.id, useRuntimeConfig(event).edition as 'ce' | 'cloud', (await managedPlatforms(event)).length)
})
