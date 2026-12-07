// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { changes, isUniqueViolation, scoped } from '../../server/db/helpers'
import { users, workspaceInvites, workspaces } from '../../server/db/schema'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

const t = tempDir('scoped-')
let db: Db
let close: () => void

const invite = (id: string, email: string) => ({ id, email, role: 'editor' as const, tokenHash: `hash-${id}`, expiresAt: 1, createdBy: 'U1', createdAt: 1 })

beforeAll(async () => {
  const m = await migratedDb(t.dir)
  db = m.db
  close = () => m.client.close()
  await db.insert(users).values({ id: 'U1', email: 'a@uji.test', name: 'A', plan: 'ce', billingAnchorAt: 1, createdAt: 1 })
  await db.insert(workspaces).values([
    { id: 'W1', slug: 'satu', name: 'Satu', ownerUserId: 'U1', createdAt: 1 },
    { id: 'W2', slug: 'dua', name: 'Dua', ownerUserId: 'U1', createdAt: 1 },
  ])
  await scoped(db, 'W1').insert(workspaceInvites, [invite('I1', 'x@uji.test'), invite('I2', 'y@uji.test')])
  await scoped(db, 'W2').insert(workspaceInvites, invite('I3', 'z@uji.test'))
})

afterAll(() => {
  close()
  t.cleanup()
})

describe('scoped', () => {
  it('insert mengisi workspace_id sendiri', async () => {
    const rows = await db.select().from(workspaceInvites)
    expect(rows.map(r => [r.id, r.workspaceId])).toEqual([['I1', 'W1'], ['I2', 'W1'], ['I3', 'W2']])
  })

  it('insert menolak workspace_id milik workspace lain', () => {
    expect(() => scoped(db, 'W1').insert(workspaceInvites, { ...invite('I9', 'q@uji.test'), workspaceId: 'W2' })).toThrow(/berbeda/)
  })

  it('select hanya melihat baris workspace-nya, termasuk dengan kondisi tambahan', async () => {
    expect((await scoped(db, 'W1').select(workspaceInvites)).map(r => r.id)).toEqual(['I1', 'I2'])
    expect(await scoped(db, 'W2').select(workspaceInvites, eq(workspaceInvites.id, 'I1'))).toEqual([])
  })

  it('update dan delete tidak menyentuh workspace lain', async () => {
    const u = await scoped(db, 'W2').update(workspaceInvites, { email: 'diubah@uji.test' })
    expect(changes(u)).toBe(1)
    const d = await scoped(db, 'W2').delete(workspaceInvites, eq(workspaceInvites.id, 'I1'))
    expect(changes(d)).toBe(0)
    const w1 = await scoped(db, 'W1').select(workspaceInvites)
    expect(w1.map(r => r.email)).toEqual(['x@uji.test', 'y@uji.test'])
  })

  it('update menolak memindahkan baris ke workspace lain', () => {
    expect(() => scoped(db, 'W1').update(workspaceInvites, { workspaceId: 'W2' })).toThrow(/berbeda/)
  })

  it('menolak workspaceId kosong', () => {
    expect(() => scoped(db, '')).toThrow(/butuh workspaceId/)
  })

  it('isUniqueViolation mengenali email ganda', async () => {
    await expect(db.insert(users).values({ id: 'U2', email: 'a@uji.test', name: 'B', plan: 'ce', billingAnchorAt: 1, createdAt: 1 }))
      .rejects.toSatisfy(isUniqueViolation)
  })
})
