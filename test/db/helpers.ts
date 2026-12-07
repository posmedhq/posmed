// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { runMigrations, type MigrationFile } from '../../server/db/migrate'
import type { Db } from '../../server/db/types'

export const MIGRATIONS_DIR = join(import.meta.dirname, '../../server/db/migrations')

export function migrationFiles(): MigrationFile[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql'))
    .map(name => ({ name, sql: readFileSync(join(MIGRATIONS_DIR, name), 'utf8') }))
}

export function tempDir(prefix: string) {
  const dir = mkdtempSync(join(process.env.POSMED_TEST_TMP ?? tmpdir(), prefix))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

export async function migratedDb(dir: string): Promise<{ client: Client, db: Db }> {
  const client = createClient({ url: `file:${join(dir, 'test.db')}` })
  await runMigrations(client, migrationFiles())
  return { client, db: drizzle(client, { schema }) as unknown as Db }
}

// Schema of the app's own tables, without SQLite and Cloudflare internal tables.
export async function schemaOf(client: Client): Promise<Record<string, string>> {
  const rows = await client.execute(
    `SELECT type, name, sql FROM sqlite_master
     WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
     ORDER BY name`,
  )
  return Object.fromEntries(rows.rows.map(r => [`${r.type}:${r.name}`, String(r.sql).replace(/\s+/g, ' ').replace(/^CREATE TABLE IF NOT EXISTS/, 'CREATE TABLE')]))
}
