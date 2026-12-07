// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, inArray, isNotNull, like, or, sql, sum } from 'drizzle-orm'
import { contents, planLimits, uploads, users, workspaces } from '../db/schema'
import { getStorage, type S3StorageConfig, type StorageDriver } from '../storage'
import type { Db } from '../db/types'
import { apiError } from './session'
import { insertNotification } from '../notifications/record'

// Where a file lives. A workspace's own bucket keeps the old values (the driver name, r2, s3, local and so on),
// files in a bucket handed out by a pool are "pool:<bucket id>". Every upload and content row stores this, so a file
// is always read and deleted from where it was written, even after the workspace changes storage.
//
// A pool is optional and only an edition registers one (the cloud does, in a Nitro plugin). Without it, which is
// always the case in CE, every workspace needs its own storage, exactly as before.
export const POOL_PREFIX = 'pool:'
export const isPoolRef = (ref: string | null | undefined): ref is string => !!ref?.startsWith(POOL_PREFIX)

export interface StoragePool {
  // A bucket for a workspace that has no storage of its own. Null when none can be given, for example every
  // bucket for its plan is full or there is none for it.
  forWorkspace: (event: H3Event, workspaceId: string) => Promise<{ ref: string, config: S3StorageConfig } | null>
  // The bucket behind a stored ref, to read or delete files written earlier. Null when the bucket is gone.
  byRef: (event: H3Event, ref: string) => Promise<S3StorageConfig | null>
  // Bytes still free in that bucket, null when it has no cap.
  room: (event: H3Event, ref: string) => Promise<number | null>
}

let pool: StoragePool | null = null

export function registerStoragePool(next: StoragePool | null) {
  pool = next
}

export function storagePool(): StoragePool | null {
  return pool
}

export interface StorageSource {
  ref: string
  storage: StorageDriver
  pooled: boolean
}

// Where new files of a workspace go: its own storage when set (callers decide whether it must have passed the test),
// otherwise a pool bucket when an edition provides one. Null when there is neither.
export async function currentStorage(event: H3Event, workspaceId: string): Promise<(StorageSource & { row: StorageRow | null }) | null> {
  const row = await loadStorageRow(event, workspaceId)
  if (row) return { ref: row.driver, storage: await storageFromRow(event, row), pooled: false, row }
  const given = pool ? await pool.forWorkspace(event, workspaceId) : null
  return given ? { ref: given.ref, storage: getStorage(given.config), pooled: true, row: null } : null
}

// The storage a file was written to. A null ref (very old rows) means the workspace's own storage.
export async function storageAt(event: H3Event, workspaceId: string, ref: string | null): Promise<StorageDriver | null> {
  if (isPoolRef(ref)) {
    const config = pool ? await pool.byRef(event, ref) : null
    return config ? getStorage(config) : null
  }
  const row = await loadStorageRow(event, workspaceId)
  if (!row || (ref && row.driver !== ref)) return null
  return storageFromRow(event, row)
}

// Bytes a workspace owner keeps in pool buckets across all their workspaces: every pooled upload whose file hasn't
// been deleted yet. A file is gone once the post using it had its media deleted (retention or by hand) or the upload
// was removed, which drops the row.
// A pooled upload whose file is already gone: the post using it had its media deleted.
function fileGone(db: Db) {
  return db.select({ one: sql`1` }).from(contents).where(and(
    eq(contents.workspaceId, uploads.workspaceId),
    isNotNull(contents.mediaDeletedAt),
    or(eq(contents.videoPath, uploads.key), eq(contents.coverPath, uploads.key), like(contents.mediaJson, sql`'%' || ${uploads.key} || '%'`)),
  ))
}

export async function pooledBytes(db: Db, ownerId: string): Promise<number> {
  const owned = (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerUserId, ownerId))).map(w => w.id)
  if (!owned.length) return 0
  const [row] = await db.select({ bytes: sum(uploads.sizeBytes) }).from(uploads).where(and(
    inArray(uploads.workspaceId, owned),
    like(uploads.storageDriver, `${POOL_PREFIX}%`),
    sql`not exists ${fileGone(db)}`,
  ))
  return Number(row?.bytes ?? 0)
}

// Bytes kept in each pool bucket, by ref, for a pool's room() and its admin page.
export async function pooledBytesByRef(db: Db): Promise<Map<string, number>> {
  const rows = await db.select({ ref: uploads.storageDriver, bytes: sum(uploads.sizeBytes) }).from(uploads)
    .where(and(like(uploads.storageDriver, `${POOL_PREFIX}%`), sql`not exists ${fileGone(db)}`))
    .groupBy(uploads.storageDriver)
  return new Map(rows.map(r => [r.ref, Number(r.bytes ?? 0)]))
}

// Plan limits that only apply to pool storage: largest video, and total space per owner.
export async function poolLimits(db: Db, workspaceId: string) {
  const [row] = await db.select({ ownerId: users.id, maxVideoMb: planLimits.maxVideoMb, storageMb: planLimits.storageMb })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  return row ?? null
}

const MB = 1024 * 1024

export type PoolProblem = { code: 'video_over_plan', maxMb: number } | { code: 'storage_over_plan', storageMb: number } | { code: 'pool_full' }

// Why a new pooled file wouldn't fit, or null: over the plan's video size (videos only), over the owner's space, or
// over what's left in the bucket.
export function poolProblem(o: { bytes: number, kind: 'video' | 'image', maxVideoMb: number | null, storageMb: number | null, usedBytes: number, room: number | null }): PoolProblem | null {
  if (o.kind === 'video' && o.maxVideoMb !== null && o.bytes > o.maxVideoMb * MB) return { code: 'video_over_plan', maxMb: o.maxVideoMb }
  if (o.storageMb !== null && o.usedBytes + o.bytes > o.storageMb * MB) return { code: 'storage_over_plan', storageMb: o.storageMb }
  if (o.room !== null && o.bytes > o.room) return { code: 'pool_full' }
  return null
}

// Refuses a new pooled file that wouldn't fit. Own storage never gets here.
export async function assertPoolRoom(event: H3Event, workspaceId: string, ref: string, bytes: number, kind: 'video' | 'image') {
  const db = getDb(event)
  const limits = await poolLimits(db, workspaceId)
  const problem = poolProblem({
    bytes,
    kind,
    maxVideoMb: limits?.maxVideoMb ?? null,
    storageMb: limits?.storageMb ?? null,
    usedBytes: limits?.storageMb != null ? await pooledBytes(db, limits.ownerId) : 0,
    room: pool ? await pool.room(event, ref) : null,
  })
  if (!problem) return
  const { code, ...extra } = problem
  throw apiError(code === 'video_over_plan' ? 413 : code === 'pool_full' ? 503 : 409, code, extra)
}

// Tells the team when an upload pushes the owner's pool storage past 80% or to 100% of the plan, once per step: the
// notice only goes out when the bytes before the upload were still under that step. Teams on their own bucket or a
// plan without a storage limit get nothing.
export async function notifyStorageStep(db: Db, workspaceId: string, ref: string, addedBytes: number, now = Date.now()) {
  if (!isPoolRef(ref)) return
  const limits = await poolLimits(db, workspaceId)
  if (!limits?.storageMb) return
  const limit = limits.storageMb * MB
  const after = await pooledBytes(db, limits.ownerId)
  const before = after - addedBytes
  const step = [100, 80].find(p => after >= limit * p / 100 && before < limit * p / 100)
  if (!step) return
  await insertNotification(db, { workspaceId, event: 'storage_full', data: { usedMb: Math.round(after / MB), limitMb: limits.storageMb, pct: step }, now })
}
