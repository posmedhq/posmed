// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Migration runner for libSQL (CE Docker). Uses exactly the same tracking table format as
// `wrangler d1 migrations apply`, so a database can move between Docker and Workers.
import type { Client } from '@libsql/client'

export const CORE_MIGRATIONS_TABLE = '__migrations_core'
// The cloud layer's migrations, numbered on their own so they never clash with core's.
export const CLOUD_MIGRATIONS_TABLE = '__migrations_cloud'

export interface MigrationFile {
  name: string
  sql: string
}

export interface MigrationTrack {
  table: string
  load: () => Promise<MigrationFile[]>
}

// Same DDL that wrangler creates.
export function trackingTableSql(table: string): string {
  return `CREATE TABLE IF NOT EXISTS "${table}"(
\t\tid         INTEGER PRIMARY KEY AUTOINCREMENT,
\t\tname       TEXT UNIQUE,
\t\tapplied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
)`
}

export function splitStatements(sql: string): string[] {
  return sql
    .split('--> statement-breakpoint')
    .map(part => part.trim())
    .filter(part => part.replace(/^--.*$/gm, '').trim().length > 0)
}

// Each file runs in one batch together with its tracking row, so a failure halfway never leaves a half-applied
// migration.
export async function runMigrations(client: Client, files: MigrationFile[], table = CORE_MIGRATIONS_TABLE): Promise<string[]> {
  await client.execute(trackingTableSql(table))
  const done = await client.execute(`SELECT name FROM "${table}"`)
  const applied = new Set(done.rows.map(row => String(row.name)))
  const pending = files
    .filter(file => file.name.endsWith('.sql') && !applied.has(file.name))
    .sort((a, b) => a.name.localeCompare(b.name))

  for (const file of pending) {
    await client.batch([
      ...splitStatements(file.sql),
      { sql: `INSERT INTO "${table}" (name) VALUES (?)`, args: [file.name] },
    ], 'write')
  }
  return pending.map(file => file.name)
}
