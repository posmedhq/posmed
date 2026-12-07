// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Proves that a D1 database built by `wrangler d1 migrations apply` is identical to what the libSQL runner builds,
// and that the runner can open it and continue without re-running migrations.
import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { afterAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../../server/db/migrate'
import { migratedDb, migrationFiles, schemaOf, tempDir } from './helpers'

const root = join(import.meta.dirname, '../..')
const t = tempDir('d1-parity-')
afterAll(() => t.cleanup())

function allSqlite(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return allSqlite(path)
    return name.endsWith('.sqlite') ? [path] : []
  })
}

// Miniflare keeps several SQLite files, so pick the one with the migrations tracking table.
async function findD1File(dir: string): Promise<string | undefined> {
  for (const path of allSqlite(dir)) {
    const c = createClient({ url: `file:${path}` })
    const r = await c.execute(`SELECT name FROM sqlite_master WHERE name = '__migrations_core'`)
    c.close()
    if (r.rows.length) return path
  }
}

describe('paritas D1 dan libSQL', () => {
  it('skema, tabel pencatat, dan data awal identik, lalu runner melanjutkan tanpa migrasi ulang', async () => {
    const state = join(t.dir, 'd1')
    execFileSync(join(root, 'node_modules/.bin/wrangler'), ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], {
      cwd: root,
      stdio: 'pipe',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
    })
    const file = await findD1File(state)
    expect(file, 'file SQLite lokal D1 tidak ditemukan').toBeTruthy()

    const d1 = createClient({ url: `file:${file}` })
    const { client: libsql } = await migratedDb(join(t.dir))

    expect(await schemaOf(d1)).toEqual(await schemaOf(libsql))

    const names = async (c: typeof d1) => (await c.execute('SELECT name FROM __migrations_core ORDER BY id')).rows.map(r => r.name)
    expect(await names(d1)).toEqual(await names(libsql))

    const plan = async (c: typeof d1) => (await c.execute('SELECT plan, status, api_enabled FROM plan_limits')).rows.map(r => ({ ...r }))
    expect(await plan(d1)).toEqual(await plan(libsql))

    expect(await runMigrations(d1, migrationFiles())).toEqual([])
    d1.close()
    libsql.close()
  }, 120_000)
})
