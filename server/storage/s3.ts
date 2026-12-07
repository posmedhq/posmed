// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// S3 driver via aws4fetch (SigV4 on top of fetch), runs on Workers and Node. Used for R2, S3, B2 and MinIO.
import { AwsClient } from 'aws4fetch'
import { assertSafeKey, type S3StorageConfig, type StorageBody, type StorageDriver, type StorageObject } from './types'

const encodeKey = (key: string) => key.split('/').map(encodeURIComponent).join('/')

export function createS3Storage(config: S3StorageConfig): StorageDriver {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: 's3',
  })
  const endpoint = new URL(config.endpoint)
  const pathStyle = config.pathStyle ?? true

  function objectUrl(key: string): URL {
    const path = encodeKey(assertSafeKey(key))
    if (pathStyle) return new URL(`${endpoint.origin}/${encodeURIComponent(config.bucket)}/${path}`)
    return new URL(`${endpoint.protocol}//${config.bucket}.${endpoint.host}/${path}`)
  }

  async function presign(key: string, method: 'GET' | 'PUT', expiresIn: number, headers: Record<string, string> = {}): Promise<string> {
    const url = objectUrl(key)
    url.searchParams.set('X-Amz-Expires', String(Math.max(1, Math.min(604_800, Math.floor(expiresIn)))))
    // allHeaders also signs content-type, so the client has to upload with the same type.
    const signed = await client.sign(url.toString(), { method, headers, aws: { signQuery: true, allHeaders: true } })
    return signed.url
  }

  // Server-side requests carry the signature in the URL, like the presigned URLs browsers use. B2 answered
  // header-signed requests from a Worker with 403 while the same request from Node passed, and the URL form is
  // accepted by every S3 provider we support.
  const send = (url: string, init: RequestInit = {}) => client.fetch(url, { ...init, aws: { signQuery: true } })

  async function check(res: Response, action: string): Promise<void> {
    if (res.ok) return
    const text = await res.text().catch(() => '')
    // HEAD has no body, so B2 and S3 say why only through these headers. Logged here because the
    // error message alone doesn't always survive the Workers log.
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? res.headers.get('x-amz-error-code') ?? undefined
    const reqId = res.headers.get('x-amz-request-id')
    const message = `Storage ${action} gagal: HTTP ${res.status}${code ? ` ${code}` : ''}`
    console.error(`[storage] ${message}${reqId ? ` (request ${reqId})` : ''}`)
    throw new Error(message)
  }

  async function presignPartUrl(key: string, uploadId: string, partNumber: number, expiresIn: number): Promise<string> {
    const url = objectUrl(key)
    url.searchParams.set('partNumber', String(partNumber))
    url.searchParams.set('uploadId', uploadId)
    url.searchParams.set('X-Amz-Expires', String(Math.max(1, Math.min(604_800, Math.floor(expiresIn)))))
    return (await client.sign(url.toString(), { method: 'PUT', aws: { signQuery: true } })).url
  }

  const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  return {
    kind: 's3',
    async put(key: string, body: StorageBody, opts = {}) {
      const headers: Record<string, string> = {}
      if (opts.contentType) headers['content-type'] = opts.contentType
      if (opts.contentLength !== undefined) headers['content-length'] = String(opts.contentLength)
      const res = await send(objectUrl(key).toString(), { method: 'PUT', headers, body: body as BodyInit })
      await check(res, 'put')
    },
    async get(key: string) {
      const res = await send(objectUrl(key).toString(), { method: 'GET' })
      if (res.status === 404) return null
      await check(res, 'get')
      return res
    },
    async head(key: string): Promise<StorageObject | null> {
      // B2 answers HEAD from a Worker with 403 while GET on the same file passes, so file info comes from a
      // one-byte GET. The full size is in Content-Range, which every S3 provider sends for ranged reads.
      const res = await send(objectUrl(key).toString(), { method: 'GET', headers: { range: 'bytes=0-0' } })
      if (res.status === 404) return null
      // An empty file can't satisfy the range, the size still comes back as "bytes */0".
      if (res.status !== 416) await check(res, 'head')
      await res.body?.cancel().catch(() => {})
      const total = /\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '')?.[1]
      return {
        size: Number(total ?? res.headers.get('content-length') ?? 0),
        contentType: res.headers.get('content-type') ?? undefined,
        etag: res.headers.get('etag')?.replace(/"/g, '') ?? undefined,
      }
    },
    async delete(key: string) {
      const res = await send(objectUrl(key).toString(), { method: 'DELETE' })
      if (res.status !== 404) await check(res, 'delete')
    },
    presignPut(key, opts) {
      return presign(key, 'PUT', opts.expiresIn, { 'content-type': opts.contentType })
    },
    presignGet(key, expiresIn) {
      return presign(key, 'GET', expiresIn)
    },
    async getRange(key: string, offset: number, length: number) {
      const res = await send(objectUrl(key).toString(), { method: 'GET', headers: { range: `bytes=${offset}-${offset + length - 1}` } })
      // 416 means the offset is past the end of the file, treated as empty so the reader stops cleanly.
      if (res.status === 416) return new Uint8Array()
      await check(res, 'get range')
      return new Uint8Array(await res.arrayBuffer())
    },
    async getRangeStream(key: string, offset: number, length: number) {
      const res = await send(objectUrl(key).toString(), { method: 'GET', headers: { range: `bytes=${offset}-${offset + length - 1}` } })
      await check(res, 'get range')
      if (!res.body) throw new Error('Storage get range gagal: respons tanpa isi.')
      return res.body
    },
    multipart: {
      async create(key, contentType) {
        const url = objectUrl(key)
        url.searchParams.set('uploads', '')
        const res = await send(url.toString(), { method: 'POST', headers: { 'content-type': contentType } })
        await check(res, 'multipart create')
        const id = /<UploadId>([^<]+)<\/UploadId>/.exec(await res.text())?.[1]
        if (!id) throw new Error('Storage multipart create gagal: UploadId tidak ada di respons.')
        return id
      },
      presignPart: presignPartUrl,
      async complete(key, uploadId, parts) {
        const url = objectUrl(key)
        url.searchParams.set('uploadId', uploadId)
        const body = `<CompleteMultipartUpload>${[...parts].sort((a, b) => a.partNumber - b.partNumber)
          .map(p => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${xmlEscape(p.etag.startsWith('"') ? p.etag : `"${p.etag}"`)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
        const res = await send(url.toString(), { method: 'POST', headers: { 'content-type': 'application/xml' }, body })
        // S3 can answer 200 with an <Error> body, so the body is checked too.
        const text = await res.text()
        if (!res.ok || text.includes('<Error>')) {
          const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1]
          throw new Error(`Storage multipart complete gagal: HTTP ${res.status}${code ? ` ${code}` : ''}`)
        }
      },
      async abort(key, uploadId) {
        const url = objectUrl(key)
        url.searchParams.set('uploadId', uploadId)
        const res = await send(url.toString(), { method: 'DELETE' })
        if (res.status !== 404) await check(res, 'multipart abort')
      },
    },
  }
}
