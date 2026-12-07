// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Waits for migrations to finish before the database is used. On CE Docker migrations run once when the server
// starts, on Workers this passes straight through because D1 is migrated with wrangler. Used by the request
// middleware and by scheduled tasks, since a task can run before the first request.
import { driverReady } from '#db-driver'
import { CLOUD_MIGRATIONS_TABLE, CORE_MIGRATIONS_TABLE, type MigrationTrack } from '../db/migrate'

// Bundled .sql files from one server asset folder: core in `migrations`, the cloud layer's in `migrations-cloud`
// (empty in CE).
async function loadMigrations(base: string) {
  const storage = useStorage(`assets:${base}`)
  const keys = (await storage.getKeys()).filter(key => key.endsWith('.sql') && !key.includes(':'))
  return Promise.all(keys.map(async (key) => {
    const raw = await storage.getItemRaw(key)
    const sql = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)
    return { name: key, sql }
  }))
}

// Core first, then the cloud layer, which may build on core tables.
const TRACKS: MigrationTrack[] = [
  { table: CORE_MIGRATIONS_TABLE, load: () => loadMigrations('migrations') },
  { table: CLOUD_MIGRATIONS_TABLE, load: () => loadMigrations('migrations-cloud') },
]

export function ensureDbReady(): Promise<void> {
  return driverReady(TRACKS)
}
