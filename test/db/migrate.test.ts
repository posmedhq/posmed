// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterEach, describe, expect, it } from 'vitest'
import { createClient } from '@libsql/client'
import { join } from 'node:path'
import { runMigrations, splitStatements } from '../../server/db/migrate'
import { migratedDb, migrationFiles, schemaOf, tempDir } from './helpers'

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach(fn => fn()))

describe('runMigrations', () => {
  it('menjalankan semua migrasi dan mengisi paket ce', async () => {
    const t = tempDir('migrate-')
    cleanups.push(t.cleanup)
    const { client } = await migratedDb(t.dir)
    const tracked = await client.execute('SELECT name FROM __migrations_core ORDER BY id')
    expect(tracked.rows.map(r => r.name)).toEqual(migrationFiles().map(f => f.name).sort())
    const plan = await client.execute(`SELECT plan, status, posts_per_month, max_workspaces FROM plan_limits`)
    expect(plan.rows).toEqual([expect.objectContaining({ plan: 'ce', status: 'available', posts_per_month: null, max_workspaces: null })])
    client.close()
  })

  it('tidak menjalankan ulang migrasi yang sudah tercatat', async () => {
    const t = tempDir('migrate-')
    cleanups.push(t.cleanup)
    const { client } = await migratedDb(t.dir)
    expect(await runMigrations(client, migrationFiles())).toEqual([])
    const plan = await client.execute('SELECT count(*) AS n FROM plan_limits')
    expect(Number(plan.rows[0]!.n)).toBe(1)
    client.close()
  })

  it('migrasi yang gagal tidak tercatat dan tidak meninggalkan setengah perubahan', async () => {
    const t = tempDir('migrate-')
    cleanups.push(t.cleanup)
    const client = createClient({ url: `file:${join(t.dir, 'x.db')}` })
    const broken = { name: '0000_rusak.sql', sql: 'CREATE TABLE a (id integer);\n--> statement-breakpoint\nINSERT INTO tabel_tidak_ada VALUES (1);' }
    await expect(runMigrations(client, [broken])).rejects.toThrow()
    const tables = await client.execute(`SELECT name FROM sqlite_master WHERE name = 'a'`)
    expect(tables.rows).toHaveLength(0)
    const tracked = await client.execute('SELECT count(*) AS n FROM __migrations_core')
    expect(Number(tracked.rows[0]!.n)).toBe(0)
    client.close()
  })

  it('urutan mengikuti nama file, bukan urutan masukan', async () => {
    const t = tempDir('migrate-')
    cleanups.push(t.cleanup)
    const client = createClient({ url: `file:${join(t.dir, 'x.db')}` })
    const applied = await runMigrations(client, [
      { name: '0001_b.sql', sql: 'INSERT INTO a VALUES (1);' },
      { name: '0000_a.sql', sql: 'CREATE TABLE a (id integer);' },
    ])
    expect(applied).toEqual(['0000_a.sql', '0001_b.sql'])
    client.close()
  })

  it('pemecah statement mengabaikan bagian kosong dan komentar', () => {
    expect(splitStatements('-- komentar saja\n--> statement-breakpoint\nSELECT 1;\n--> statement-breakpoint\n')).toEqual(['SELECT 1;'])
  })

  it('skema cocok dengan definisi Drizzle, termasuk unique dan foreign key', async () => {
    const t = tempDir('migrate-')
    cleanups.push(t.cleanup)
    const { client } = await migratedDb(t.dir)
    const schema = await schemaOf(client)
    expect(Object.keys(schema).filter(k => k.startsWith('table:')).sort()).toEqual([
      'table:__migrations_core',
      'table:announcements',
      'table:api_keys',
      'table:brand_channels',
      'table:brands',
      'table:calendar_feeds',
      'table:channel_tokens',
      'table:channels',
      'table:contents',
      'table:email_tokens',
      'table:feature_flags',
      'table:images',
      'table:jobs',
      'table:login_tokens',
      'table:notification_reads',
      'table:notifications',
      'table:oauth_states',
      'table:passkeys',
      'table:plan_limits',
      'table:platform_credentials',
      'table:platform_quota',
      'table:rate_limits',
      'table:sessions',
      'table:storage_configs',
      'table:system_logs',
      'table:system_settings',
      'table:target_events',
      'table:targets',
      'table:uploads',
      'table:usage_counters',
      'table:user_identities',
      'table:user_mfa',
      'table:users',
      'table:webhook_deliveries',
      'table:webhooks',
      'table:workspace_integrations',
      'table:workspace_invites',
      'table:workspace_members',
      'table:workspaces',
    ])
    expect(schema['index:user_identities_provider_user']).toContain('UNIQUE')
    expect(schema['table:workspace_members']).toContain('PRIMARY KEY(`workspace_id`, `user_id`)')
    expect(schema['table:users']).toContain('REFERENCES `plan_limits`(`plan`)')
    expect(schema['index:brands_workspace_slug']).toContain('UNIQUE')
    expect(schema['table:brand_channels']).toContain('PRIMARY KEY(`brand_id`, `channel_id`)')
    client.close()
  })
})
