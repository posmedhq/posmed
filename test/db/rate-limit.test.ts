// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { apiRateLimits, clearRateLimit, consumeRateLimit } from '../../server/utils/rate-limit'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-rate-')

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('rate limit', () => {
  it('menolak setelah batas, lalu terbuka lagi setelah jendela lewat', async () => {
    const t0 = 1_000_000
    for (let i = 0; i < 3; i++) expect((await consumeRateLimit(db, 'uji:a', 3, 60, t0 + i)).ok).toBe(true)
    const blocked = await consumeRateLimit(db, 'uji:a', 3, 60, t0 + 10)
    expect(blocked.ok).toBe(false)
    expect(blocked.retryAfter).toBe(60)
    expect((await consumeRateLimit(db, 'uji:a', 3, 60, t0 + 60_000)).ok).toBe(true)
  })

  it('kunci berbeda dihitung terpisah', async () => {
    expect((await consumeRateLimit(db, 'uji:b', 1, 60, 1)).ok).toBe(true)
    expect((await consumeRateLimit(db, 'uji:c', 1, 60, 1)).ok).toBe(true)
    expect((await consumeRateLimit(db, 'uji:b', 1, 60, 2)).ok).toBe(false)
  })

  it('aman dipanggil bersamaan', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => consumeRateLimit(db, 'uji:d', 5, 60, 5)))
    expect(results.filter(r => r.ok)).toHaveLength(5)
  })

  it('clear mengosongkan hitungan', async () => {
    await consumeRateLimit(db, 'uji:e', 1, 60, 1)
    await clearRateLimit(db, 'uji:e')
    expect((await consumeRateLimit(db, 'uji:e', 1, 60, 2)).ok).toBe(true)
  })

  it('hasil menyertakan jumlah request di jendela ini, untuk header X-RateLimit-Remaining', async () => {
    const t0 = 5_000_000
    expect((await consumeRateLimit(db, 'uji:hitung', 5, 60, t0)).count).toBe(1)
    expect((await consumeRateLimit(db, 'uji:hitung', 5, 60, t0 + 1)).count).toBe(2)
  })

  it('batas API bawaan 120 dan 30 per menit, bisa diubah lewat env', () => {
    expect(apiRateLimits(undefined as never)).toEqual({ perMinute: 120, uploadsPerMinute: 30 })
    process.env.POSMED_API_RATE_PER_MINUTE = '600'
    process.env.POSMED_API_UPLOAD_RATE_PER_MINUTE = 'bukan angka'
    expect(apiRateLimits(undefined as never)).toEqual({ perMinute: 600, uploadsPerMinute: 30 })
    delete process.env.POSMED_API_RATE_PER_MINUTE
    delete process.env.POSMED_API_UPLOAD_RATE_PER_MINUTE
  })
})
