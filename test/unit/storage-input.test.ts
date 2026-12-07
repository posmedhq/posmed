// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { parseStorageInput, r2Endpoint, storageErrorHint } from '../../server/utils/workspace-storage'

const keys = { accessKeyId: 'AKID', secretAccessKey: 'rahasia' }

describe('isian penyimpanan', () => {
  it('R2 cukup account ID, endpoint dan region dibentuk otomatis', () => {
    const { input, fields } = parseStorageInput({ driver: 'r2', accountId: '0123456789ABCDEF0123456789ABCDEF', bucket: 'Posmed-Media', ...keys })
    expect(fields).toEqual({})
    expect(input).toMatchObject({ endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', region: 'auto', bucket: 'posmed-media', pathStyle: true })
  })

  it('AWS S3 memakai virtual-host, B2 path-style, keduanya dari region', () => {
    expect(parseStorageInput({ driver: 's3', region: 'ap-southeast-3', bucket: 'posmed', ...keys }).input).toMatchObject({ endpoint: 'https://s3.ap-southeast-3.amazonaws.com', pathStyle: false })
    expect(parseStorageInput({ driver: 'b2', region: 'us-west-004', bucket: 'posmed', ...keys }).input).toMatchObject({ endpoint: 'https://s3.us-west-004.backblazeb2.com', pathStyle: true })
  })

  it('MinIO boleh http di jaringan sendiri dan bisa mematikan path-style', () => {
    const { input, fields } = parseStorageInput({ driver: 'minio', endpoint: 'http://minio:9000/abaikan', bucket: 'posmed', pathStyle: false, ...keys }, { allowPrivate: true })
    expect(fields).toEqual({})
    expect(input).toMatchObject({ endpoint: 'http://minio:9000', region: 'us-east-1', pathStyle: false })
  })

  it('menolak isian yang salah', () => {
    // Endpoints inside the server's network are refused unless the operator opts in.
    for (const endpoint of ['http://minio:9000', 'http://127.0.0.1:9000', 'http://169.254.169.254', 'http://10.0.0.5:9000', 'http://nas.local'])
      expect(parseStorageInput({ driver: 'minio', endpoint, bucket: 'posmed', ...keys }).fields, endpoint).toEqual({ endpoint: 'private_address' })
    expect(parseStorageInput({ driver: 'minio', endpoint: 'https://s3.contoh.id', bucket: 'posmed', ...keys }).fields).toEqual({})
    expect(parseStorageInput({ driver: 'ftp' }).fields).toEqual({ driver: 'required' })
    expect(parseStorageInput({ driver: 'r2', accountId: 'bukan-id', bucket: 'A', ...keys }).fields).toEqual({ accountId: 'invalid_account_id', bucket: 'invalid_bucket' })
    expect(parseStorageInput({ driver: 's3', bucket: 'posmed', ...keys }).fields).toEqual({ region: 'invalid_region' })
    expect(parseStorageInput({ driver: 'minio', endpoint: 'file:///etc', bucket: 'posmed', ...keys }).fields).toEqual({ endpoint: 'invalid_endpoint' })
  })

  it('disk server tidak butuh isian lain', () => {
    expect(parseStorageInput({ driver: 'local' })).toEqual({ input: expect.objectContaining({ driver: 'local', bucket: null }), fields: {} })
  })
})

describe('petunjuk error tes tulis-baca', () => {
  it('mengenali penyebab umum', () => {
    expect(storageErrorHint('fetch failed')).toBe('connect')
    expect(storageErrorHint('Storage put gagal: HTTP 403 SignatureDoesNotMatch')).toBe('credentials')
    expect(storageErrorHint('Storage put gagal: HTTP 403 AccessDenied')).toBe('access_denied')
    expect(storageErrorHint('Storage put gagal: HTTP 404 NoSuchBucket')).toBe('no_bucket')
    expect(storageErrorHint('Isi file yang dibaca berbeda dengan yang ditulis.')).toBe('mismatch')
    expect(storageErrorHint('HTTP 500 InternalError')).toBe('unknown')
  })
})

describe('endpoint R2', () => {
  const id = '0123456789abcdef0123456789abcdef'
  it('dari Account ID atau URL S3 API, termasuk jurisdiction', () => {
    expect(r2Endpoint(id)).toBe(`https://${id}.r2.cloudflarestorage.com`)
    expect(r2Endpoint(`https://${id}.r2.cloudflarestorage.com/posmed-media`)).toBe(`https://${id}.r2.cloudflarestorage.com`)
    expect(r2Endpoint(`https://${id}.eu.r2.cloudflarestorage.com`)).toBe(`https://${id}.eu.r2.cloudflarestorage.com`)
  })

  it('menolak alamat yang bukan endpoint R2', () => {
    expect(r2Endpoint('https://jahat.id')).toBeNull()
    expect(r2Endpoint(`https://${id}.r2.cloudflarestorage.com.jahat.id`)).toBeNull()
    expect(r2Endpoint('123')).toBeNull()
    expect(r2Endpoint(null)).toBeNull()
  })
})

describe('cek CORS bucket', async () => {
  const { afterEach, vi } = await import('vitest')
  const { corsAllows, corsPolicy } = await import('../../server/utils/workspace-storage')
  const { getStorage } = await import('../../server/storage')
  const r2 = getStorage({ driver: 's3', endpoint: 'https://akun.r2.cloudflarestorage.com', region: 'auto', bucket: 'posmed', accessKeyId: 'A', secretAccessKey: 'B' })
  afterEach(() => vi.unstubAllGlobals())

  it('lolos kalau bucket mengizinkan origin Posmed', async () => {
    const seen: Request[] = []
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      seen.push(new Request(input, init))
      return new Response(null, { status: 200, headers: { 'access-control-allow-origin': 'https://posmed.contoh.id' } })
    })
    expect(await corsAllows(r2, 'https://posmed.contoh.id')).toBe(true)
    expect(seen[0]!.method).toBe('OPTIONS')
    expect(seen[0]!.headers.get('origin')).toBe('https://posmed.contoh.id')
  })

  it('gagal kalau CORS belum diatur', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }))
    expect(await corsAllows(r2, 'https://posmed.contoh.id')).toBe(false)
    expect(storageErrorHint('CORS bucket belum mengizinkan upload dari https://posmed.contoh.id.')).toBe('cors')
  })

  it('aturan CORS berisi origin Posmed dan ETag untuk multipart', () => {
    expect(JSON.parse(corsPolicy('https://posmed.contoh.id'))).toEqual([{ AllowedOrigins: ['https://posmed.contoh.id'], AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['content-type'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }])
  })
})
