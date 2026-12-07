// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { planLimits, users, workspaceInvites, workspaceMembers, workspaces } from '../../server/db/schema'
import { canCreateWorkspace, findMembership, listWorkspaces, pickWorkspace, workspaceSlug } from '../../server/utils/workspace'
import { billingPeriod, currentUsage } from '../../server/utils/usage'
import { canAddMember, findInvite, INVITE_TTL } from '../../server/utils/invite'
import { sha256Hex } from '../../server/utils/secrets'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-ws-')
const now = Date.UTC(2026, 10, 6)

async function addUser(id: string, plan: 'ce' | 'free' = 'ce') {
  await db.insert(users).values({ id, email: `${id}@contoh.id`, name: id, plan, billingAnchorAt: now, createdAt: now })
}
async function addWorkspace(id: string, owner: string, createdAt = now) {
  await db.insert(workspaces).values({ id, slug: id, name: `WS ${id}`, ownerUserId: owner, createdAt })
  await db.insert(workspaceMembers).values({ workspaceId: id, userId: owner, role: 'owner', createdAt })
}

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await addUser('a')
  await addUser('b')
  await addWorkspace('wsA1', 'a', now)
  await addWorkspace('wsA2', 'a', now + 1)
  await addWorkspace('wsB', 'b', now)
  // User b is invited as an editor in wsA2.
  await db.insert(workspaceMembers).values({ workspaceId: 'wsA2', userId: 'b', role: 'editor', createdAt: now })
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('isolasi workspace', () => {
  it('pengguna hanya melihat workspace tempat ia menjadi anggota', async () => {
    expect((await listWorkspaces(db, 'a')).map(w => [w.id, w.role])).toEqual([['wsA1', 'owner'], ['wsA2', 'owner']])
    expect((await listWorkspaces(db, 'b')).map(w => [w.id, w.role])).toEqual([['wsB', 'owner'], ['wsA2', 'editor']])
  })

  it('cookie berisi workspace orang lain diabaikan, kembali ke workspace sendiri', async () => {
    const list = await listWorkspaces(db, 'a')
    expect(pickWorkspace(list, 'wsB')?.id).toBe('wsA1')
    expect(pickWorkspace(list, 'wsA2')?.id).toBe('wsA2')
    expect(pickWorkspace(list, undefined)?.id).toBe('wsA1')
    expect(pickWorkspace([], 'wsA1')).toBeNull()
  })

  it('pindah ke workspace orang lain tidak menemukan keanggotaan', async () => {
    expect(await findMembership(db, 'a', 'wsB')).toBeNull()
    expect(await findMembership(db, 'b', 'wsA1')).toBeNull()
    expect((await findMembership(db, 'b', 'wsA2'))?.role).toBe('editor')
  })

  it('workspace yang ditangguhkan tidak muncul', async () => {
    await db.update(workspaces).set({ suspendedAt: now }).where(eq(workspaces.id, 'wsA2'))
    expect((await listWorkspaces(db, 'b')).map(w => w.id)).toEqual(['wsB'])
    await db.update(workspaces).set({ suspendedAt: null }).where(eq(workspaces.id, 'wsA2'))
  })
})

describe('batas jumlah workspace', () => {
  it('paket ce tanpa batas', async () => {
    expect(await canCreateWorkspace(db, 'a')).toBe(true)
  })

  it('mengikuti max_workspaces paket pemilik', async () => {
    await db.insert(planLimits).values({ plan: 'free', maxWorkspaces: 1, updatedAt: now })
    await addUser('c', 'free')
    expect(await canCreateWorkspace(db, 'c')).toBe(true)
    await addWorkspace('wsC', 'c')
    expect(await canCreateWorkspace(db, 'c')).toBe(false)
  })

  it('slug dari nama ditambah 4 karakter ID', () => {
    expect(workspaceSlug('Ohkokbisa Studio', '01M6QTHGTH5K4B3PN2951MRSJQ')).toBe('ohkokbisa-studio-rsjq')
  })
})

describe('periode tagihan', () => {
  it('bulanan dari tanggal anchor', () => {
    const anchor = Date.UTC(2026, 0, 15)
    expect(billingPeriod(anchor, Date.UTC(2026, 10, 6))).toEqual({ start: '2026-10-15', end: '2026-11-14' })
    expect(billingPeriod(anchor, Date.UTC(2026, 10, 15))).toEqual({ start: '2026-11-15', end: '2026-12-14' })
  })

  it('anchor tanggal 31 memakai tanggal terakhir bulan pendek', () => {
    const anchor = Date.UTC(2026, 0, 31)
    expect(billingPeriod(anchor, Date.UTC(2026, 1, 28, 12))).toEqual({ start: '2026-02-28', end: '2026-03-30' })
    expect(billingPeriod(anchor, Date.UTC(2026, 1, 20))).toEqual({ start: '2026-01-31', end: '2026-02-27' })
  })

  it('baris pemakaian dibuat sekali per periode', async () => {
    const first = await currentUsage(db, 'a', now, now)
    const again = await currentUsage(db, 'a', now, now + 1000)
    expect(first.periodStart).toBe('2026-11-06')
    expect(again).toEqual(first)
  })
})

describe('undangan anggota', () => {
  it('paket ce tanpa batas anggota', async () => {
    expect(await canAddMember(db, 'wsA1', now)).toBe(true)
  })

  it('batas anggota menghitung anggota dan undangan yang masih berlaku', async () => {
    await db.update(planLimits).set({ maxMembers: 2 }).where(eq(planLimits.plan, 'free'))
    expect(await canAddMember(db, 'wsC', now)).toBe(true)
    await db.insert(workspaceInvites).values({ id: 'inv1', workspaceId: 'wsC', email: 'x@contoh.id', role: 'editor', tokenHash: await sha256Hex('tok-1'), expiresAt: now + INVITE_TTL, createdBy: 'c', createdAt: now })
    expect(await canAddMember(db, 'wsC', now)).toBe(false)
    // Expired invites are not counted.
    expect(await canAddMember(db, 'wsC', now + INVITE_TTL + 1)).toBe(true)
  })

  it('status link undangan', async () => {
    expect((await findInvite(db, 'tok-1', now))?.status).toBe('valid')
    expect((await findInvite(db, 'tok-1', now + INVITE_TTL + 1))?.status).toBe('expired')
    await db.update(workspaceInvites).set({ acceptedAt: now }).where(eq(workspaceInvites.id, 'inv1'))
    expect((await findInvite(db, 'tok-1', now))?.status).toBe('used')
    expect(await findInvite(db, 'token-salah', now)).toBeNull()
  })

  it('undangan ke workspace yang ditangguhkan tidak bisa dipakai', async () => {
    await db.insert(workspaceInvites).values({ id: 'inv2', workspaceId: 'wsB', email: 'y@contoh.id', role: 'editor', tokenHash: await sha256Hex('tok-2'), expiresAt: now + INVITE_TTL, createdBy: 'b', createdAt: now })
    await db.update(workspaces).set({ suspendedAt: now }).where(eq(workspaces.id, 'wsB'))
    expect(await findInvite(db, 'tok-2', now)).toBeNull()
    await db.update(workspaces).set({ suspendedAt: null }).where(eq(workspaces.id, 'wsB'))
  })
})
