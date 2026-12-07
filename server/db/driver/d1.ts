// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Workers driver. D1 migrations run through `wrangler d1 migrations apply`, not at request time.
import type { H3Event } from 'h3'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../schema'
import type { Db } from '../types'

interface D1Env {
  DB?: Parameters<typeof drizzle>[0]
}

export function useDriverDb(event?: H3Event): Db {
  const env = (event?.context as { cloudflare?: { env?: D1Env } } | undefined)?.cloudflare?.env
  if (!env?.DB) throw new Error('Binding D1 "DB" tidak ditemukan. Cek [[d1_databases]] di wrangler.toml.')
  return drizzle(env.DB, { schema }) as unknown as Db
}

export function driverReady(_loadMigrations?: unknown): Promise<void> {
  return Promise.resolve()
}
