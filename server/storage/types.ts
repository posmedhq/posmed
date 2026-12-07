// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Storage interface for videos and covers. Every driver has the same shape, so upload and publish code
// doesn't care whether the file is on R2, S3, B2, MinIO or server disk (CE Docker).
export type StorageBody = ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string

export interface StorageObject {
  size: number
  contentType?: string
  etag?: string
}

export interface StorageDriver {
  readonly kind: 's3' | 'local'
  put(key: string, body: StorageBody, opts?: { contentType?: string, contentLength?: number }): Promise<void>
  // File content as a Response so it can be streamed without loading it all into memory. null if missing.
  get(key: string): Promise<Response | null>
  head(key: string): Promise<StorageObject | null>
  delete(key: string): Promise<void>
  // URL for uploading straight from the browser or CLI without going through the server. null if the driver can't.
  presignPut(key: string, opts: { contentType: string, expiresIn: number }): Promise<string | null>
  // Temporary read URL, for platforms that download the video from a URL (Instagram, Facebook).
  presignGet(key: string, expiresIn: number): Promise<string | null>
  // Part of a file, for reading the MP4 header without downloading the whole video.
  getRange(key: string, offset: number, length: number): Promise<Uint8Array>
  // Part of a file as a stream, for sending video to a platform in large chunks without holding the
  // whole chunk in memory (Workers have a 128 MB limit).
  getRangeStream(key: string, offset: number, length: number): Promise<ReadableStream<Uint8Array>>
  // Multipart upload for large files, straight from the browser to the bucket. null if the driver can't.
  multipart: MultipartSupport | null
}

export interface MultipartSupport {
  create(key: string, contentType: string): Promise<string>
  presignPart(key: string, uploadId: string, partNumber: number, expiresIn: number): Promise<string>
  complete(key: string, uploadId: string, parts: { partNumber: number, etag: string }[]): Promise<void>
  abort(key: string, uploadId: string): Promise<void>
}

export interface S3StorageConfig {
  driver: 's3'
  // Examples. R2: https://<account>.r2.cloudflarestorage.com, B2: https://s3.<region>.backblazeb2.com
  endpoint: string
  // R2 uses "auto".
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  // Path-style (endpoint/bucket/key) for R2, B2 and MinIO. AWS S3 uses virtual-host style (bucket.endpoint/key).
  pathStyle?: boolean
}

export interface LocalStorageConfig {
  driver: 'local'
  // Folder on disk, for example the Docker volume ./data/media.
  root: string
}

export type StorageConfig = S3StorageConfig | LocalStorageConfig

// File keys are always relative, with no ../ and no control characters, so they can't escape the bucket or folder.
export function assertSafeKey(key: string): string {
  if (!key || key.length > 512 || key.startsWith('/') || key.includes('\\') || [...key].some(c => c.charCodeAt(0) < 32)) {
    throw new Error(`Kunci file tidak valid: ${JSON.stringify(key)}`)
  }
  if (key.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(`Kunci file tidak valid: ${JSON.stringify(key)}`)
  }
  return key
}
