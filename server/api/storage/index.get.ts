// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Storage settings for the active workspace, without secrets.
// pool: when an edition provides pool storage, whether this workspace uses it (it has no bucket of its own), with the
// owner's usage and plan limits for the meter.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const row = await loadStorageRow(event, ctx.workspace.id)
  const limits = storagePool() ? await poolLimits(getDb(event), ctx.workspace.id) : null
  const pool = storagePool()
    ? { active: !row, usedBytes: limits ? await pooledBytes(getDb(event), limits.ownerId) : 0, storageMb: limits?.storageMb ?? null, maxVideoMb: limits?.maxVideoMb ?? null }
    : null
  // publicMedia: Posmed is publicly reachable over HTTPS, so photos on the server disk can still go to Instagram.
  return { config: await publicStorageView(event, row), pool, localAvailable: !isWorkers(), localRoot: isWorkers() ? null : localStorageRoot(event), publicMedia: !!reachableOrigin(event) }
})
