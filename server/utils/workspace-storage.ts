// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { storageConfigs } from '../db/schema'
import { getStorage, type StorageConfig, type StorageDriver } from '../storage'
import { ulid } from './ids'
import { isPrivateHost } from './private-host'

// Workspace-owned storage from the storage_configs table. The secret is only decrypted when used.
export type StorageDriverName = 'r2' | 's3' | 'b2' | 'minio' | 'local'
export type StorageRow = typeof storageConfigs.$inferSelect

// Disk folder for the local driver on CE Docker, for example the ./data/media volume.
export function localStorageRoot(event: H3Event): string {
  return readEnv(event, 'POSMED_STORAGE_DIR') ?? '.data/media'
}

export async function loadStorageRow(event: H3Event, workspaceId: string): Promise<StorageRow | null> {
  const [row] = await getDb(event).select().from(storageConfigs).where(eq(storageConfigs.workspaceId, workspaceId)).limit(1)
  return row ?? null
}

export async function storageFromRow(event: H3Event, row: StorageRow): Promise<StorageDriver> {
  if (row.driver === 'local') {
    if (isWorkers()) throw apiError(400, 'storage_local_unsupported')
    return getStorage({ driver: 'local', root: localStorageRoot(event) })
  }
  const key = encryptionKey(event)
  const config: StorageConfig = {
    driver: 's3',
    endpoint: row.endpoint!,
    region: row.region || 'auto',
    bucket: row.bucket!,
    accessKeyId: await decryptSecret(row.accessKeyEnc!, key),
    secretAccessKey: await decryptSecret(row.secretKeyEnc!, key),
    pathStyle: row.pathStyle,
  }
  return getStorage(config)
}

// Workspace storage ready to use, or null if not configured.
// Where new files of the workspace go (its own storage, or a pool bucket when an edition provides one). To read a file
// that already exists, use storageAt() with the ref stored next to it.
export async function workspaceStorage(event: H3Event, workspaceId: string): Promise<StorageDriver | null> {
  return (await currentStorage(event, workspaceId))?.storage ?? null
}

// Browser-safe view: no secret, access key shows only its last 4 characters.
export async function publicStorageView(event: H3Event, row: StorageRow | null) {
  if (!row) return null
  let accessKeyHint: string | null = null
  if (row.accessKeyEnc) {
    const access = await decryptSecret(row.accessKeyEnc, encryptionKey(event)).catch(() => '')
    accessKeyHint = access ? `••••${access.slice(-4)}` : null
  }
  return {
    driver: row.driver,
    endpoint: row.endpoint,
    region: row.region,
    bucket: row.bucket,
    pathStyle: row.pathStyle,
    accessKeyHint,
    hasSecret: Boolean(row.secretKeyEnc),
    status: row.status,
    lastError: row.lastError,
    verifiedAt: row.verifiedAt,
    retentionDays: row.retentionDays,
  }
}

const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

// The account's R2 S3 endpoint: https://<account_id>[.<jurisdiction>].r2.cloudflarestorage.com.
// R2 bucket names are only unique within one account, so the Account ID has to be in the address.
export function r2Endpoint(value: string | null): string | null {
  const raw = value?.trim().toLowerCase()
  if (!raw) return null
  if (/^[0-9a-f]{32}$/.test(raw)) return `https://${raw}.r2.cloudflarestorage.com`
  try {
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname
    const match = /^([0-9a-f]{32})(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$/.exec(host)
    return match ? `https://${host}` : null
  }
  catch {
    return null
  }
}
const REGION_RE = /^[a-z0-9-]{2,32}$/

export interface StorageInput {
  driver: StorageDriverName
  endpoint: string | null
  region: string | null
  bucket: string | null
  pathStyle: boolean
  accessKeyId: string | null
  secretAccessKey: string | null
}

// Validates and tidies the form input. R2, S3 and B2 endpoints are built from the account ID or region, so users
// don't type a URL. http and internal addresses are only accepted for MinIO, which usually sits on a private network.
// allowPrivate lets a custom endpoint point inside the server's network (POSMED_STORAGE_ALLOW_PRIVATE=1), for MinIO
// running next to Posmed. Off by default, so a team owner can't use the storage test to probe internal services.
export function parseStorageInput(body: Record<string, unknown>, opts: { allowPrivate?: boolean } = {}): { input?: StorageInput, fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  const str = (v: unknown, max = 512) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
  const driver = ['r2', 's3', 'b2', 'minio', 'local'].includes(String(body.driver)) ? body.driver as StorageDriverName : null
  if (!driver) return { fields: { driver: 'required' } }
  if (driver === 'local') {
    return { input: { driver, endpoint: null, region: null, bucket: null, pathStyle: true, accessKeyId: null, secretAccessKey: null }, fields }
  }

  const bucket = str(body.bucket, 63)?.toLowerCase() ?? null
  if (!bucket) fields.bucket = 'required'
  else if (!BUCKET_RE.test(bucket)) fields.bucket = 'invalid_bucket'

  let endpoint: string | null = null
  let region = str(body.region, 32)?.toLowerCase() ?? null
  let pathStyle = true
  if (driver === 'r2') {
    // Either just the Account ID, or the "S3 API" URL from the bucket page, which also includes a jurisdiction like eu.
    endpoint = r2Endpoint(str(body.accountId, 300))
    if (!endpoint) fields.accountId = 'invalid_account_id'
    region = 'auto'
  }
  else if (driver === 's3' || driver === 'b2') {
    if (!region || !REGION_RE.test(region)) fields.region = 'invalid_region'
    else endpoint = driver === 's3' ? `https://s3.${region}.amazonaws.com` : `https://s3.${region}.backblazeb2.com`
    pathStyle = driver === 'b2'
  }
  else {
    const raw = str(body.endpoint)
    try {
      const url = new URL(raw ?? '')
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protokol')
      if (!opts.allowPrivate && isPrivateHost(url.hostname)) fields.endpoint = 'private_address'
      else endpoint = url.origin
    }
    catch {
      fields.endpoint = 'invalid_endpoint'
    }
    region = region && REGION_RE.test(region) ? region : 'us-east-1'
    pathStyle = body.pathStyle !== false
  }

  return {
    input: { driver, endpoint, region, bucket, pathStyle, accessKeyId: str(body.accessKeyId, 256), secretAccessKey: str(body.secretAccessKey, 256) },
    fields,
  }
}

// Common reasons the write-read test ("Tes tulis-baca") fails, so users know what to fix. The original message is
// still shown below it.
export type StorageErrorHint = 'connect' | 'credentials' | 'access_denied' | 'no_bucket' | 'mismatch' | 'cors' | 'unknown'

export function storageErrorHint(message: string): StorageErrorHint {
  if (/^CORS /.test(message)) return 'cors'
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|getaddrinfo/i.test(message)) return 'connect'
  if (/InvalidAccessKeyId|SignatureDoesNotMatch|InvalidToken|Unauthorized|HTTP 401/i.test(message)) return 'credentials'
  if (/AccessDenied|HTTP 403/i.test(message)) return 'access_denied'
  if (/NoSuchBucket|HTTP 404/i.test(message)) return 'no_bucket'
  if (/berbeda|masih ada/i.test(message)) return 'mismatch'
  return 'unknown'
}

// Preflight like the one a browser sends before uploading to a presigned URL from the Posmed domain.
export async function corsAllows(storage: StorageDriver, origin: string): Promise<boolean> {
  const url = await storage.presignPut(`posmed-test/cors-${ulid()}.mp4`, { contentType: 'video/mp4', expiresIn: 300 })
  if (!url) return true
  const res = await fetch(url, {
    method: 'OPTIONS',
    headers: { 'origin': origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' },
  }).catch(() => null)
  const allowed = res?.headers.get('access-control-allow-origin')
  return Boolean(res && res.status < 400 && (allowed === '*' || allowed === origin))
}

// CORS rules to paste into the bucket settings. The browser needs to see ETag to complete a multipart upload.
export function corsPolicy(origin: string): string {
  return JSON.stringify([{ AllowedOrigins: [origin], AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['content-type'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }], null, 2)
}

// Deletes files from the storage they were written to, for retention and for deleting by hand. Files on own storage
// that has since been switched can't be reached, so they're skipped and the content is still marked as deleted.
export function fileRemover(event: H3Event) {
  return async (workspaceId: string, storageRef: string | null, key: string) => {
    await (await storageAt(event, workspaceId, storageRef))?.delete(key)
  }
}
