// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { brandChannels, brands, channels, planLimits, users, workspaceMembers, workspaces } from '../../server/db/schema'
import { brandChannelValues, canAddBrand, loadBrands, parseBrandInput, resolveBrandSlug, validTime, workspaceChannelIds } from '../../server/utils/brands'
import type { Db } from '../../server/db/types'
import { migratedDb, tempDir } from './helpers'

let db: Db
let client: Client
const tmp = tempDir('posmed-brand-')
const now = Date.UTC(2026, 10, 7)

async function addWorkspace(id: string, plan: 'ce' | 'free' = 'ce') {
  await db.insert(users).values({ id: `u-${id}`, email: `${id}@contoh.id`, name: id, plan, billingAnchorAt: now, createdAt: now })
  await db.insert(workspaces).values({ id, slug: id, name: id, ownerUserId: `u-${id}`, createdAt: now })
  await db.insert(workspaceMembers).values({ workspaceId: id, userId: `u-${id}`, role: 'owner', createdAt: now })
}
async function addChannel(id: string, workspaceId: string, platform: 'youtube' | 'instagram' = 'youtube') {
  await db.insert(channels).values({ id, workspaceId, platform, externalId: id, displayName: id, createdAt: now, updatedAt: now })
}
async function addBrand(id: string, workspaceId: string, name: string, slug: string, channelIds: string[]) {
  await db.insert(brands).values({ id, workspaceId, slug, name, timezone: 'Asia/Jakarta', createdAt: now, updatedAt: now })
  const input = { name, slug, timezone: 'Asia/Jakarta', channels: channelIds.map(c => ({ channelId: c, defaultTime: '07:00' })) }
  if (channelIds.length) await db.insert(brandChannels).values(brandChannelValues(id, input, now))
}

beforeAll(async () => {
  ({ db, client } = await migratedDb(tmp.dir))
  await addWorkspace('wsA')
  await addWorkspace('wsB')
  await addChannel('chA1', 'wsA')
  await addChannel('chA2', 'wsA', 'instagram')
  await addChannel('chB1', 'wsB')
  await addBrand('brA', 'wsA', 'Oh Kok Bisa', 'ohkokbisa', ['chA2', 'chA1'])
  await addBrand('brA2', 'wsA', 'Toko Dewi', 'tokodewi', ['chA2'])
  await addBrand('brB', 'wsB', 'Oh Kok Bisa', 'ohkokbisa', ['chB1'])
})
afterAll(() => {
  client.close()
  tmp.cleanup()
})

describe('jam default', () => {
  it('hanya menerima HH:MM 24 jam', () => {
    expect(validTime('07:00')).toBe('07:00')
    expect(validTime('23:59')).toBe('23:59')
    expect(validTime('24:00')).toBeNull()
    expect(validTime('7:00')).toBeNull()
    expect(validTime(700)).toBeNull()
  })
})

describe('isi form brand', () => {
  const ids = new Set(['chA1', 'chA2'])

  it('form lengkap diterima, nama dirapikan', () => {
    const { input } = parseBrandInput({ name: '  Oh   Kok Bisa ', timezone: 'Asia/Jakarta', channels: [{ channelId: 'chA1', defaultTime: '07:00' }] }, ids)
    expect(input).toEqual({ name: 'Oh Kok Bisa', slug: null, timezone: 'Asia/Jakarta', channels: [{ channelId: 'chA1', defaultTime: '07:00' }] })
  })

  it('akun dari tim lain, dobel, atau jam salah ditolak', () => {
    expect(parseBrandInput({ name: 'X', timezone: 'Asia/Jakarta', channels: [{ channelId: 'chB1', defaultTime: '07:00' }] }, ids).fields).toEqual({ channels: 'invalid_channels' })
    expect(parseBrandInput({ name: 'X', timezone: 'Asia/Jakarta', channels: [{ channelId: 'chA1', defaultTime: '07:00' }, { channelId: 'chA1', defaultTime: '08:00' }] }, ids).fields).toEqual({ channels: 'invalid_channels' })
    expect(parseBrandInput({ name: 'X', timezone: 'Asia/Jakarta', channels: [{ channelId: 'chA1', defaultTime: '25:00' }] }, ids).fields).toEqual({ channels: 'invalid_time' })
  })

  it('nama, zona waktu, slug, dan akun wajib benar', () => {
    expect(parseBrandInput({ name: 'X', slug: 'toko-dewi', timezone: 'Asia/Jakarta', channels: [{ channelId: 'chA1', defaultTime: '07:00' }] }, ids).fields).toEqual({ slug: 'invalid_slug' })
    expect(parseBrandInput({ name: '', slug: 'Ada Spasi', timezone: 'Mars/Olympus', channels: [] }, ids).fields).toEqual({
      name: 'required',
      slug: 'invalid_slug',
      timezone: 'invalid_timezone',
      channels: 'channels_required',
    })
  })
})

describe('slug brand', () => {
  const input = (name: string, slug: string | null = null) => ({ name, slug, timezone: 'Asia/Jakarta', channels: [] })

  it('slug otomatis diberi angka kalau sudah dipakai di tim yang sama', async () => {
    expect(await resolveBrandSlug(db, 'wsA', input('Oh Kok Bisa!'))).toBe('ohkokbisa2')
    expect(await resolveBrandSlug(db, 'wsA', input('Kafé Ñusa 21'))).toBe('kafenusa21')
    expect(await resolveBrandSlug(db, 'wsA', input('★★'))).toBe('brand')
  })

  it('slug yang diketik sendiri harus bebas, kecuali milik brand itu sendiri', async () => {
    expect(await resolveBrandSlug(db, 'wsA', input('Lain', 'tokodewi'))).toBeNull()
    expect(await resolveBrandSlug(db, 'wsA', input('Toko Dewi', 'tokodewi'), 'brA2')).toBe('tokodewi')
  })
})

describe('daftar brand', () => {
  it('hanya brand tim sendiri, akun urut sesuai posisi, satu akun boleh di dua brand', async () => {
    const list = await loadBrands(db, 'wsA')
    expect(list.map(b => b.name)).toEqual(['Oh Kok Bisa', 'Toko Dewi'])
    expect(list[0]!.channels.map(c => c.id)).toEqual(['chA2', 'chA1'])
    expect(list[1]!.channels.map(c => c.id)).toEqual(['chA2'])
    expect((await loadBrands(db, 'wsA', 'brB'))).toEqual([])
    expect([...await workspaceChannelIds(db, 'wsB')]).toEqual(['chB1'])
  })

  it('memutus akun menghapusnya dari semua brand, brandnya tetap ada', async () => {
    await db.delete(channels).where(eq(channels.id, 'chA2'))
    const list = await loadBrands(db, 'wsA')
    expect(list.map(b => b.channels.map(c => c.id))).toEqual([['chA1'], []])
  })
})

describe('batas paket', () => {
  it('CE tanpa batas, paket dengan max_brands dibatasi', async () => {
    expect(await canAddBrand(db, 'wsA')).toBe(true)
    await db.update(planLimits).set({ maxBrands: 1 }).where(eq(planLimits.plan, 'ce'))
    expect(await canAddBrand(db, 'wsB')).toBe(false)
    await db.update(planLimits).set({ maxBrands: null }).where(eq(planLimits.plan, 'ce'))
  })
})
