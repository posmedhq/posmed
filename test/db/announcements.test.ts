// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { announcements } from '../../server/db/schema'
import { activeAnnouncement } from '../../server/utils/system-settings'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-announce-')
const T = Date.UTC(2026, 10, 26, 3)
const HOUR = 3_600_000
const row = (id: string, startsAt: number, extra: Partial<typeof announcements.$inferInsert> = {}) => ({ id, textId: id, textEn: '', tone: 'info' as const, startsAt, createdAt: startsAt, ...extra })

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('pengumuman', () => {
  it('menampilkan yang terbaru yang sudah mulai dan belum berakhir atau dihentikan', async () => {
    expect(await activeAnnouncement(db, T)).toBeNull()
    await db.insert(announcements).values([
      row('lama', T - 5 * HOUR),
      row('berakhir', T - 3 * HOUR, { endsAt: T - HOUR }),
      row('dihentikan', T - 2 * HOUR, { stoppedAt: T - HOUR }),
      row('nanti', T + HOUR),
    ])
    expect((await activeAnnouncement(db, T))?.text.id).toBe('lama')
    await db.insert(announcements).values(row('baru', T - HOUR, { endsAt: T + HOUR, tone: 'warn' }))
    expect(await activeAnnouncement(db, T)).toMatchObject({ text: { id: 'baru' }, tone: 'warn', until: T + HOUR })
    // Once the newest ends, the older one still running shows again.
    expect((await activeAnnouncement(db, T + 2 * HOUR))?.text.id).toBe('nanti')
  })
})
