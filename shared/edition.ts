// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// The edition is fixed at build time. Core code doesn't branch on this value directly,
// cloud behavior plugs in through the layer and extension points.
export const EDITIONS = ['ce', 'cloud'] as const
export type Edition = (typeof EDITIONS)[number]

export function parseEdition(value: string | undefined): Edition {
  const edition = (value ?? 'ce').trim().toLowerCase()
  if (!EDITIONS.includes(edition as Edition)) {
    throw new Error(`POSMED_EDITION tidak dikenal: "${value}". Pilihan: ${EDITIONS.join(', ')}.`)
  }
  return edition as Edition
}

// A cloud build must include the cloud layer, so no cloud build quietly ships as CE only.
export function resolveCloudLayer(edition: Edition, layer: string | undefined): string[] {
  if (edition === 'ce') {
    if (layer) throw new Error('POSMED_CLOUD_LAYER hanya boleh diisi saat POSMED_EDITION=cloud.')
    return []
  }
  if (!layer) throw new Error('POSMED_EDITION=cloud butuh POSMED_CLOUD_LAYER, misalnya path ke repo posmed-cloud.')
  return [layer]
}

// Folder of the cloud layer's own migrations, or null when there is none (CE, or a layer without migrations yet).
export function cloudMigrationsDir(edition: Edition, layer: string | undefined): string | null {
  if (edition !== 'cloud' || !layer) return null
  const dir = resolve(layer, 'server/db/migrations')
  return existsSync(dir) ? dir : null
}
