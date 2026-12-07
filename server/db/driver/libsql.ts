// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// CE Docker driver. Only included in the node-server build, via the #db-driver alias in nuxt.config.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../schema'
import { runMigrations, type MigrationTrack } from '../migrate'
import type { Db } from '../types'

let client: Client | undefined
let db: Db | undefined
let ready: Promise<void> | undefined

function databaseUrl(): string {
  return process.env.POSMED_DATABASE_URL ?? 'file:.data/posmed.db'
}

function open(): Client {
  if (!client) {
    const url = databaseUrl()
    if (url.startsWith('file:') && !url.includes(':memory:')) {
      mkdirSync(dirname(url.slice('file:'.length)), { recursive: true })
    }
    client = createClient({ url })
    db = drizzle(client, { schema }) as unknown as Db
  }
  return client
}

// The event argument is only used by the D1 driver, but it's accepted here so both drivers have the same shape.
export function useDriverDb(_event?: unknown): Db {
  open()
  return db!
}

// Migrations run once when the server starts, track by track in order, and every request waits for them to finish.
// A track with no files (the cloud track in CE) doesn't even create its tracking table.
export function driverReady(tracks: MigrationTrack[]): Promise<void> {
  ready ??= (async () => {
    for (const track of tracks) {
      const files = await track.load()
      if (!files.length) continue
      const applied = await runMigrations(open(), files, track.table)
      if (applied.length) console.info(`[posmed] migrasi dijalankan: ${applied.join(', ')}`)
    }
  })()
  return ready
}
