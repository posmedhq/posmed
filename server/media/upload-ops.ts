// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, eq, like, or } from 'drizzle-orm'
import { contents, uploads } from '../db/schema'
import { COVER_MAX_BYTES, COVER_MIN_SIDE, imageInfo } from './image'
import { PHOTO_MAX_BYTES, PHOTO_MIN_SIDE } from '../../shared/photos'
import { logFile } from '../notifications/record'

// Upload endpoint logic, shared by the dashboard route (/api/uploads, camelCase fields) and the public API route
// (/api/v1/uploads, snake_case fields). Functions here use camelCase names, the v1 route maps its input and
// output. Errors are thrown as apiError with camelCase field names.

export interface UploadActor { workspaceId: string, userId: string }

const PHOTO_MAX_SIDE = 4096

// Where a new file goes. Own storage must have passed the write-read test. A pool bucket also has to have room for
// the file within the plan (see assertPoolRoom).
export async function verifiedStorage(event: H3Event, workspaceId: string, bytes: number, kind: 'video' | 'image') {
  const source = await currentStorage(event, workspaceId)
  if (!source) throw apiError(409, storagePool() ? 'pool_full' : 'storage_not_configured')
  if (source.row && source.row.status !== 'ok') throw apiError(409, 'storage_not_verified')
  if (source.pooled) await assertPoolRoom(event, workspaceId, source.ref, bytes, kind)
  return source
}

// Requests permission to upload a video. Returns a presigned URL (or per-part URLs for large files) so the video goes
// straight to storage. Storage must have passed the write-read test ("Tes tulis-baca").
export async function startUpload(event: H3Event, actor: UploadActor, input: { filename: unknown, size: unknown, contentType: unknown }, apiBase: '/api' | '/api/v1') {
  const size = Number(input.size)
  const contentType = typeof input.contentType === 'string' ? input.contentType.toLowerCase() : ''
  const fields: Record<string, string> = {}
  if (!Number.isInteger(size) || size <= 0) fields.size = 'required'
  else if (size > MAX_UPLOAD_BYTES) fields.size = 'file_too_large'
  if (!VIDEO_TYPES.includes(contentType)) fields.contentType = 'unsupported_type'
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })

  const { ref, storage } = await verifiedStorage(event, actor.workspaceId, size, 'video')
  const now = Date.now()
  const id = ulid(now)
  const key = uploadKey(actor.workspaceId, id)
  const plan = await planUpload(event, storage, id, key, size, contentType, apiBase)
  await getDb(event).insert(uploads).values({
    id,
    workspaceId: actor.workspaceId,
    createdBy: actor.userId,
    storageDriver: ref,
    key,
    filename: cleanFilename(input.filename),
    contentType,
    sizeBytes: size,
    mode: plan.mode,
    multipartId: plan.multipartId ?? null,
    partSize: plan.partSize ?? null,
    createdAt: now,
    expiresAt: now + UPLOAD_TTL,
  })
  const { multipartId: _m, ...forClient } = plan
  return { id, ...forClient }
}

// Upload target for server disk (CE Docker). The body is streamed to disk without buffering it in memory.
export async function writeLocalUpload(event: H3Event, actor: UploadActor, id: string) {
  const row = await loadUpload(event, actor.workspaceId, id)
  if (row.mode !== 'local' || row.status !== 'pending') throw apiError(409, 'upload_not_pending')
  const length = Number(getRequestHeader(event, 'content-length'))
  if (length !== row.sizeBytes) throw apiError(422, 'size_mismatch')
  const stream = getRequestWebStream(event)
  if (!stream) throw apiError(400, 'empty_body')

  const storage = await workspaceStorage(event, actor.workspaceId)
  if (!storage || storage.kind !== 'local') throw apiError(409, 'storage_changed')
  await storage.put(row.key, stream, { contentType: row.contentType, contentLength: length })
  await getDb(event).update(uploads).set({ expiresAt: Date.now() + UPLOAD_TTL }).where(eq(uploads.id, row.id))
}

// Finishes an upload: joins multipart parts, checks the file exists and the size matches, then reads the MP4 header
// and checks it against each platform's limits. Unreadable videos are marked invalid with their code.
export async function completeUpload(event: H3Event, actor: UploadActor, id: string, parts: { partNumber: unknown, etag: unknown }[]) {
  const row = await loadUpload(event, actor.workspaceId, id)
  if (row.status !== 'pending') return publicUpload(row)

  const storage = await storageAt(event, actor.workspaceId, row.storageDriver)
  if (!storage) throw apiError(409, 'storage_changed')

  if (row.mode === 'multipart') {
    const clean = parts
      .map(p => ({ partNumber: Number(p.partNumber), etag: String(p.etag ?? '') }))
      .filter(p => Number.isInteger(p.partNumber) && p.partNumber > 0 && p.etag)
    const expected = Math.ceil(row.sizeBytes / (row.partSize ?? PART_SIZE))
    if (clean.length !== expected) throw apiError(422, 'parts_mismatch', { expected })
    await storage.multipart!.complete(row.key, row.multipartId!, clean)
  }

  const head = await storage.head(row.key)
  if (!head) throw apiError(409, 'upload_missing')
  if (head.size !== row.sizeBytes) throw apiError(422, 'size_mismatch')

  const result = await probeStored(storage, row.key, head.size)
  const set = {
    status: result.info ? 'ready' as const : 'invalid' as const,
    infoJson: result.info ? JSON.stringify(result.info) : null,
    checksJson: result.checks ? JSON.stringify(result.checks) : null,
    errorCode: result.errorCode,
    completedAt: Date.now(),
  }
  await getDb(event).update(uploads).set(set).where(eq(uploads.id, row.id))
  await logFile(getDb(event), { workspaceId: row.workspaceId, uploaded: true, source: 'api', filename: row.filename, size: row.sizeBytes, kind: 'video', uploadId: row.id, now: set.completedAt })
  await notifyStorageStep(getDb(event), row.workspaceId, row.storageDriver, row.sizeBytes, set.completedAt)
  return publicUpload({ ...row, ...set })
}

// Deletes an upload and its file. Unfinished multipart uploads are aborted so their parts don't linger.
// reason tells the log whether someone deleted it or left the upload page without saving.
export async function removeUpload(event: H3Event, actor: UploadActor, id: string, reason: 'removed' | 'left_page' = 'removed') {
  const row = await loadUpload(event, actor.workspaceId, id)
  // A post keeps pointing at the uploaded file, so deleting it would break a scheduled post.
  const [used] = await getDb(event).select({ id: contents.id }).from(contents).where(and(
    eq(contents.workspaceId, actor.workspaceId),
    or(eq(contents.videoPath, row.key), eq(contents.coverPath, row.key), like(contents.mediaJson, `%${row.key}%`)),
  )).limit(1)
  if (used) throw apiError(409, 'upload_in_use')
  const storage = await storageAt(event, actor.workspaceId, row.storageDriver)
  if (storage) {
    if (row.mode === 'multipart' && row.status === 'pending' && row.multipartId) await storage.multipart?.abort(row.key, row.multipartId).catch(() => {})
    await storage.delete(row.key).catch(() => {})
  }
  await getDb(event).delete(uploads).where(eq(uploads.id, row.id))
  await logFile(getDb(event), { workspaceId: row.workspaceId, uploaded: false, source: 'api', filename: row.filename, size: row.sizeBytes, reason, uploadId: row.id, now: Date.now() })
}

// Small images (covers and photos) go through the server because their contents need checking. The body is the raw
// file.
async function storeImage(event: H3Event, actor: UploadActor, opts: { folder: 'c' | 'p', type: string, bytes: Uint8Array, filename: string, width: number, height: number }) {
  const { ref, storage } = await verifiedStorage(event, actor.workspaceId, opts.bytes.length, 'image')
  const now = Date.now()
  const id = ulid(now)
  const key = `w/${actor.workspaceId}/${opts.folder}/${id}.${opts.type === 'image/png' ? 'png' : 'jpg'}`
  await storage.put(key, opts.bytes, { contentType: opts.type, contentLength: opts.bytes.length })
  await getDb(event).insert(uploads).values({
    id,
    workspaceId: actor.workspaceId,
    createdBy: actor.userId,
    storageDriver: ref,
    key,
    filename: opts.filename,
    contentType: opts.type,
    sizeBytes: opts.bytes.length,
    mode: 'single',
    status: 'ready',
    infoJson: JSON.stringify({ width: opts.width, height: opts.height }),
    createdAt: now,
    completedAt: now,
    expiresAt: now,
  })
  await logFile(getDb(event), { workspaceId: actor.workspaceId, uploaded: true, source: 'api', filename: opts.filename, size: opts.bytes.length, kind: opts.folder === 'c' ? 'cover' : 'photo', uploadId: id, now })
  await notifyStorageStep(getDb(event), actor.workspaceId, ref, opts.bytes.length, now)
  return id
}

// JPEG or PNG cover, max 2 MB. The result is a ready upload that gets referenced when creating content.
export async function uploadCoverImage(event: H3Event, actor: UploadActor) {
  const bytes = await readSmallBody(event, COVER_MAX_BYTES, 'cover', 'cover_too_large')
  if (!bytes) throw apiError(422, 'invalid_input', { fields: { cover: 'required' } })
  const info = imageInfo(bytes)
  if (!info) throw apiError(422, 'invalid_input', { fields: { cover: 'cover_type' } })
  if (Math.max(info.width, info.height) < COVER_MIN_SIDE) throw apiError(422, 'invalid_input', { fields: { cover: 'cover_too_small' } })
  const id = await storeImage(event, actor, { folder: 'c', type: info.type, bytes, filename: `cover.${info.type === 'image/png' ? 'png' : 'jpg'}`, width: info.width, height: info.height })
  return { id, contentType: info.type, width: info.width, height: info.height, sizeBytes: bytes.length }
}

// One JPEG photo for a photo post or carousel, including the Instagram version that's already cropped or padded.
export async function uploadPhotoImage(event: H3Event, actor: UploadActor) {
  const bytes = await readSmallBody(event, PHOTO_MAX_BYTES, 'photo', 'photo_too_large')
  if (!bytes) throw apiError(422, 'invalid_input', { fields: { photo: 'required' } })
  const info = imageInfo(bytes)
  if (!info || info.type !== 'image/jpeg') throw apiError(422, 'invalid_input', { fields: { photo: 'photo_type' } })
  if (Math.min(info.width, info.height) < PHOTO_MIN_SIDE) throw apiError(422, 'invalid_input', { fields: { photo: 'photo_too_small' } })
  if (Math.max(info.width, info.height) > PHOTO_MAX_SIDE) throw apiError(422, 'invalid_input', { fields: { photo: 'photo_too_large' } })
  const id = await storeImage(event, actor, { folder: 'p', type: 'image/jpeg', bytes, filename: 'photo.jpg', width: info.width, height: info.height })
  return { id, width: info.width, height: info.height, sizeBytes: bytes.length }
}
