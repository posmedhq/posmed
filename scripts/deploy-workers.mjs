#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Deploys Posmed to Cloudflare Workers with your own D1 database, without changing wrangler.toml in the repo.
// Used as the deploy command in Workers Builds, or run by hand after `pnpm build:workers`.
//
//   POSMED_D1_ID=<id from `wrangler d1 create`> node scripts/deploy-workers.mjs
//
// Variables:
//   POSMED_D1_ID     required, the D1 database ID
//   POSMED_D1_NAME   optional, the D1 database name (default: posmed)
//   POSMED_WORKER_NAME  optional, the Worker name (default: name in wrangler.toml, which is posmed). In Workers Builds
//                    set it to the Worker name shown in the dashboard.
//
// Steps: write wrangler.deploy.toml (a copy of wrangler.toml with the real ID, not tracked by git), apply pending
// D1 migrations, then `wrangler deploy`. A cloud build (POSMED_CLOUD_LAYER set) also applies the layer's own
// migrations from <layer>/server/db/migrations, tracked in __migrations_cloud, after the core ones. Secrets like PASSWORD_PEPPER are set separately via
// `wrangler secret put` or the dashboard, and a deploy doesn't remove them.
// Add --dry-run to print the config that would be used without running anything.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const dryRun = process.argv.includes('--dry-run')
const id = (process.env.POSMED_D1_ID ?? '').trim()
const name = (process.env.POSMED_D1_NAME ?? 'posmed').trim()
const worker = (process.env.POSMED_WORKER_NAME ?? '').trim()

function fail(message) {
  console.error(`[deploy] ${message}`)
  process.exit(1)
}

if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail('POSMED_D1_ID wajib diisi dengan ID database D1, misalnya dari `npx wrangler d1 create posmed`.')
if (!/^[\w-]+$/.test(name)) fail('POSMED_D1_NAME hanya boleh huruf, angka, garis bawah, dan tanda hubung.')
if (worker && !/^[a-z0-9-]+$/.test(worker)) fail('POSMED_WORKER_NAME hanya boleh huruf kecil, angka, dan tanda hubung.')
if (!dryRun && !existsSync('.output/server/index.mjs')) fail('Build Workers belum ada. Jalankan `pnpm build:workers` dulu.')

const source = readFileSync('wrangler.toml', 'utf8')
let config = source
  .replace(/^database_id\s*=.*$/m, `database_id = "${id}"`)
  .replace(/^database_name\s*=.*$/m, `database_name = "${name}"`)
if (!config.includes(`database_id = "${id}"`)) fail('Blok [[d1_databases]] tidak ditemukan di wrangler.toml.')
if (worker) config = config.replace(/^name\s*=.*$/m, `name = "${worker}"`)

const header = '# Dibuat oleh scripts/deploy-workers.mjs dari wrangler.toml. Jangan diubah atau di-commit.\n'
writeFileSync('wrangler.deploy.toml', header + config)

// Same database, the cloud layer's migration folder and tracking table. Only used to apply migrations.
const layer = (process.env.POSMED_CLOUD_LAYER ?? '').trim()
const cloudDir = layer ? resolve(layer, 'server/db/migrations') : ''
const cloud = cloudDir && existsSync(cloudDir)
if (cloud) {
  const cloudConfig = config
    .replace(/^migrations_dir\s*=.*$/m, `migrations_dir = ${JSON.stringify(cloudDir)}`)
    .replace(/^migrations_table\s*=.*$/m, 'migrations_table = "__migrations_cloud"')
  writeFileSync('wrangler.cloud-migrations.toml', header + cloudConfig)
}
console.log(`[deploy] Worker ${worker || 'sesuai wrangler.toml'}, D1 ${name} (${id})`)
if (dryRun) {
  console.log(header + config)
  process.exit(0)
}

function run(args, configFile = 'wrangler.deploy.toml') {
  console.log(`[deploy] wrangler ${args.join(' ')}${configFile === 'wrangler.deploy.toml' ? '' : ` (${configFile})`}`)
  // CI=1 so wrangler doesn't ask for interactive confirmation while applying migrations.
  const res = spawnSync('npx', ['wrangler', ...args, '--config', configFile], { stdio: 'inherit', env: { ...process.env, CI: '1' } })
  if (res.status !== 0) fail(`wrangler ${args[0]} gagal (kode ${res.status ?? res.signal}).`)
}

// Migrate first, so new code never runs against an old schema.
run(['d1', 'migrations', 'apply', 'DB', '--remote'])
if (cloud) run(['d1', 'migrations', 'apply', 'DB', '--remote'], 'wrangler.cloud-migrations.toml')
run(['deploy'])
console.log('[deploy] Selesai.')
