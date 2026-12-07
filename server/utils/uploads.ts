// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, lt, notExists, or, sql } from 'drizzle-orm'
import { contents, uploads } from '../db/schema'
import type { Db } from '../db/types'
import { checkPlatforms, Mp4Error, probeMp4, type Mp4Info } from '../media/mp4'
import type { StorageDriver } from '../storage'
import { logFile } from '../notifications/record'

// Video upload straight from the browser or CLI to workspace storage, without passing through server memory.
// Under 100 MB it's one presigned URL, above that S3 multipart with per-part URLs, and server disk goes through a
// Posmed route.
export const MAX_UPLOAD_BYTES = 5 * 1024 ** 3
export const MULTIPART_THRESHOLD = 100 * 1024 ** 2
export const PART_SIZE = 64 * 1024 ** 2
export const UPLOAD_TTL = 24 * 60 * 60 * 1000
// Finished uploads never used by any content (an ingest or "Unggah" form that didn't go through) are deleted so
// storage doesn't bloat, for example a video uploaded and then refused by a plan limit. A day still leaves room for
// scripts that upload first and schedule later.
export const UNUSED_UPLOAD_TTL = 24 * 60 * 60 * 1000
// Uploads that failed the video check are useless, so they're deleted sooner.
export const INVALID_UPLOAD_TTL = 24 * 60 * 60 * 1000
const URL_TTL_SECONDS = 2 * 60 * 60
export const VIDEO_TYPES = ['video/mp4']

export type UploadRow = typeof uploads.$inferSelect

export async function loadUpload(event: H3Event, workspaceId: string, id: string): Promise<UploadRow> {
  const [row] = await getDb(event).select().from(uploads).where(and(eq(uploads.id, id), eq(uploads.workspaceId, workspaceId))).limit(1)
  if (!row) throw apiError(404, 'not_found')
  return row
}

// The file name is only stored for display. The storage key is built from the ID, so odd names are harmless.
export function cleanFilename(name: unknown): string {
  const text = typeof name === 'string' ? [...name.normalize('NFKC')].map(c => c.charCodeAt(0) < 32 || c === '/' || c === '\\' ? ' ' : c).join('').trim() : ''
  return (text || 'video.mp4').slice(0, 200)
}

export function uploadKey(workspaceId: string, id: string): string {
  return `w/${workspaceId}/u/${id}.mp4`
}

export interface UploadPlan {
  mode: 'single' | 'multipart' | 'local'
  url?: string
  method: 'PUT'
  headers: Record<string, string>
  parts?: { partNumber: number, url: string }[]
  partSize?: number
  multipartId?: string
}

// Upload method returned to the client. URLs are valid for 2 hours.
export async function planUpload(event: H3Event, storage: StorageDriver, id: string, key: string, size: number, contentType: string, apiBase = '/api'): Promise<UploadPlan> {
  if (storage.kind === 'local') {
    return { mode: 'local', url: `${publicOrigin(event)}${apiBase}/uploads/${id}/file`, method: 'PUT', headers: { 'content-type': contentType } }
  }
  if (size <= MULTIPART_THRESHOLD || !storage.multipart) {
    const url = await storage.presignPut(key, { contentType, expiresIn: URL_TTL_SECONDS })
    return { mode: 'single', url: url!, method: 'PUT', headers: { 'content-type': contentType } }
  }
  const multipartId = await storage.multipart.create(key, contentType)
  const count = Math.ceil(size / PART_SIZE)
  const parts = await Promise.all(Array.from({ length: count }, (_, i) =>
    storage.multipart!.presignPart(key, multipartId, i + 1, URL_TTL_SECONDS).then(url => ({ partNumber: i + 1, url }))))
  return { mode: 'multipart', method: 'PUT', headers: {}, parts, partSize: PART_SIZE, multipartId }
}

export interface ProbeResult {
  info: Mp4Info | null
  checks: ReturnType<typeof checkPlatforms> | null
  errorCode: string | null
}

// Reads the MP4 header straight from storage via Range, only a few KB.
export async function probeStored(storage: StorageDriver, key: string, size: number): Promise<ProbeResult> {
  try {
    const info = await probeMp4({ size, readAt: (offset, length) => storage.getRange(key, offset, length) })
    return { info, checks: checkPlatforms(info), errorCode: null }
  }
  catch (err) {
    if (err instanceof Mp4Error) return { info: null, checks: null, errorCode: err.code }
    throw err
  }
}

export function publicUpload(row: UploadRow) {
  return {
    id: row.id,
    filename: row.filename,
    sizeBytes: row.sizeBytes,
    status: row.status,
    info: row.infoJson ? JSON.parse(row.infoJson) as Mp4Info : null,
    checks: row.checksJson ? JSON.parse(row.checksJson) as ProbeResult['checks'] : null,
    errorCode: row.errorCode,
    createdAt: row.createdAt,
  }
}

// Abandoned uploads (tab closed midway) are cleaned up after they expire. Unfinished multipart uploads are
// aborted so leftover parts don't eat bucket quota. Called by the per-minute scheduled task.
// Uploads that can be cleaned up: unfinished and past expiry, finished but unused by any content for
// more than a day, or failed the check more than a day ago. Files used as a content's video, cover, thumbnail or
// photo are never included, however old the row is.
export async function staleUploads(db: Db, now: number, limit = 20): Promise<UploadRow[]> {
  const doneAt = sql`coalesce(${uploads.completedAt}, ${uploads.createdAt})`
  const unused = notExists(db.select({ id: contents.id }).from(contents)
    .where(and(eq(contents.workspaceId, uploads.workspaceId), or(eq(contents.videoPath, uploads.key), eq(contents.coverPath, uploads.key), eq(contents.thumbPath, uploads.key), sql`instr(${contents.mediaJson}, ${uploads.key}) > 0`))))
  return db.select().from(uploads).where(or(
    and(eq(uploads.status, 'pending'), lt(uploads.expiresAt, now)),
    and(eq(uploads.status, 'ready'), lt(doneAt, now - UNUSED_UPLOAD_TTL), unused),
    and(eq(uploads.status, 'invalid'), lt(doneAt, now - INVALID_UPLOAD_TTL), unused),
  )).limit(limit)
}

export async function cleanupExpiredUploads(event: H3Event, now = Date.now(), limit = 20): Promise<number> {
  const db = getDb(event)
  const rows = await staleUploads(db, now, limit)
  for (const row of rows) {
    try {
      const storage = await storageAt(event, row.workspaceId, row.storageDriver)
      if (storage) {
        if (row.mode === 'multipart' && row.multipartId) await storage.multipart?.abort(row.key, row.multipartId).catch(() => {})
        await storage.delete(row.key).catch(() => {})
      }
    }
    catch (err) {
      console.error('[posmed] gagal membersihkan upload', row.id, err)
    }
    await db.delete(uploads).where(eq(uploads.id, row.id))
    const reason = row.status === 'pending' ? 'unfinished' : row.status === 'invalid' ? 'invalid' : 'unused'
    await logFile(db, { workspaceId: row.workspaceId, uploaded: false, source: 'worker', filename: row.filename, size: row.sizeBytes, reason, uploadId: row.id, now })
  }
  return rows.length
}
