// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStorage } from '../../server/storage'
import { assertSafeKey } from '../../server/storage/types'

describe('kunci file', () => {
  it('menerima kunci relatif biasa', () => {
    expect(assertSafeKey('ws_01/video/01ABC.mp4')).toBe('ws_01/video/01ABC.mp4')
  })

  it('menolak kunci yang bisa keluar dari bucket atau folder', () => {
    for (const bad of ['', '/etc/passwd', '../rahasia', 'a/../../b', 'a//b', 'a\\b', 'a/./b', 'a\u0000b']) {
      expect(() => assertSafeKey(bad), bad).toThrow()
    }
  })
})

describe('driver local', () => {
  const root = mkdtempSync(join(process.env.POSMED_TEST_TMP ?? tmpdir(), 'posmed-storage-'))
  const storage = getStorage({ driver: 'local', root })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('tulis, baca, info, dan hapus', async () => {
    await storage.put('ws/video/a.mp4', 'isi video')
    expect(await storage.head('ws/video/a.mp4')).toEqual({ size: 9 })
    expect(await (await storage.get('ws/video/a.mp4'))!.text()).toBe('isi video')
    await storage.delete('ws/video/a.mp4')
    expect(await storage.head('ws/video/a.mp4')).toBeNull()
    expect(await storage.get('ws/video/a.mp4')).toBeNull()
  })

  it('menerima stream dan tidak meninggalkan file sementara', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('bagian 1, '))
        c.enqueue(new TextEncoder().encode('bagian 2'))
        c.close()
      },
    })
    await storage.put('ws/stream.bin', body)
    expect(await (await storage.get('ws/stream.bin'))!.text()).toBe('bagian 1, bagian 2')
    expect(existsSync(join(root, 'ws'))).toBe(true)
  })

  it('membaca sebagian file untuk header MP4', async () => {
    await storage.put('ws/range.bin', '0123456789')
    expect(new TextDecoder().decode(await storage.getRange('ws/range.bin', 3, 4))).toBe('3456')
    expect((await storage.getRange('ws/range.bin', 8, 10)).length).toBe(2)
  })

  it('membaca sebagian file sebagai stream untuk upload per potongan', async () => {
    await storage.put('ws/range.bin', '0123456789')
    expect(await new Response(await storage.getRangeStream('ws/range.bin', 2, 5)).text()).toBe('23456')
    await expect(storage.getRangeStream('ws/tidak-ada.bin', 0, 1)).rejects.toThrow()
  })

  it('tidak mendukung URL presigned, file disajikan lewat endpoint Posmed', async () => {
    expect(await storage.presignPut('ws/a.mp4', { contentType: 'video/mp4', expiresIn: 600 })).toBeNull()
    expect(await storage.presignGet('ws/a.mp4', 600)).toBeNull()
  })
})

describe('driver s3', () => {
  const r2 = getStorage({
    driver: 's3',
    endpoint: 'https://akun123.r2.cloudflarestorage.com',
    region: 'auto',
    bucket: 'posmed-media',
    accessKeyId: 'AKIDUJI',
    secretAccessKey: 'rahasia-uji',
  })
  const calls: Request[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
    calls.length = 0
  })
  const stubFetch = (res: () => Response) => vi.stubGlobal('fetch', async (req: Request) => {
    calls.push(req)
    return res()
  })

  it('upload memakai URL path-style dan tanda tangan SigV4 di URL', async () => {
    stubFetch(() => new Response(null, { status: 200 }))
    await r2.put('ws/video/kenapa es.mp4', 'isi', { contentType: 'video/mp4' })
    expect(calls[0]!.method).toBe('PUT')
    const url = new URL(calls[0]!.url)
    expect(url.origin + url.pathname).toBe('https://akun123.r2.cloudflarestorage.com/posmed-media/ws/video/kenapa%20es.mp4')
    expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/^AKIDUJI\/\d{8}\/auto\/s3\/aws4_request$/)
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
    expect(calls[0]!.headers.get('authorization')).toBeNull()
  })

  it('head memakai GET 1 byte dan membaca ukuran dari Content-Range', async () => {
    stubFetch(() => new Response('x', { status: 206, headers: { 'content-range': 'bytes 0-0/31930566', 'content-length': '1', 'content-type': 'video/mp4', 'etag': '"abc"' } }))
    expect(await r2.head('ws/a.mp4')).toEqual({ size: 31930566, contentType: 'video/mp4', etag: 'abc' })
    expect(calls[0]!.method).toBe('GET')
    expect(calls[0]!.headers.get('range')).toBe('bytes=0-0')
    vi.unstubAllGlobals()
    stubFetch(() => new Response(null, { status: 416, headers: { 'content-range': 'bytes */0' } }))
    expect((await r2.head('ws/kosong.txt'))?.size).toBe(0)
  })

  it('head membaca ukuran dan tipe, 404 menjadi null', async () => {
    stubFetch(() => new Response(null, { status: 200, headers: { 'content-length': '1234', 'content-type': 'video/mp4', 'etag': '"abc"' } }))
    expect(await r2.head('ws/a.mp4')).toEqual({ size: 1234, contentType: 'video/mp4', etag: 'abc' })
    vi.unstubAllGlobals()
    stubFetch(() => new Response(null, { status: 404 }))
    expect(await r2.head('ws/tidak-ada.mp4')).toBeNull()
  })

  it('error dari bucket menyebut kode S3', async () => {
    stubFetch(() => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }))
    await expect(r2.put('ws/a.mp4', 'x')).rejects.toThrow('HTTP 403 AccessDenied')
  })

  it('URL presigned upload berisi masa berlaku dan tanda tangan, tanpa memanggil jaringan', async () => {
    stubFetch(() => new Response(null, { status: 500 }))
    const url = new URL((await r2.presignPut('ws/a.mp4', { contentType: 'video/mp4', expiresIn: 900 }))!)
    expect(calls).toHaveLength(0)
    expect(url.pathname).toBe('/posmed-media/ws/a.mp4')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type')
  })

  it('baca sebagian file memakai header Range', async () => {
    stubFetch(() => new Response(new Uint8Array([1, 2, 3]), { status: 206 }))
    expect([...await r2.getRange('ws/a.mp4', 100, 3)]).toEqual([1, 2, 3])
    expect(calls[0]!.headers.get('range')).toBe('bytes=100-102')
  })

  it('baca sebagian file sebagai stream memakai header Range', async () => {
    stubFetch(() => new Response(new Uint8Array([4, 5]), { status: 206 }))
    const stream = await r2.getRangeStream('ws/a.mp4', 10, 2)
    expect([...new Uint8Array(await new Response(stream).arrayBuffer())]).toEqual([4, 5])
    expect(calls[0]!.headers.get('range')).toBe('bytes=10-11')
  })

  it('multipart: buat, URL per bagian, lalu selesaikan', async () => {
    stubFetch(() => new Response('<InitiateMultipartUploadResult><UploadId>up-123</UploadId></InitiateMultipartUploadResult>'))
    expect(await r2.multipart!.create('ws/besar.mp4', 'video/mp4')).toBe('up-123')
    expect(calls[0]!.method).toBe('POST')
    expect(new URL(calls[0]!.url).searchParams.has('uploads')).toBe(true)

    const part = new URL(await r2.multipart!.presignPart('ws/besar.mp4', 'up-123', 2, 3600))
    expect(part.searchParams.get('partNumber')).toBe('2')
    expect(part.searchParams.get('uploadId')).toBe('up-123')
    expect(part.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)

    vi.unstubAllGlobals()
    calls.length = 0
    stubFetch(() => new Response('<CompleteMultipartUploadResult></CompleteMultipartUploadResult>'))
    await r2.multipart!.complete('ws/besar.mp4', 'up-123', [{ partNumber: 2, etag: 'bbb' }, { partNumber: 1, etag: '"aaa"' }])
    const body = await calls[0]!.text()
    expect(body).toBe('<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;aaa&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;bbb&quot;</ETag></Part></CompleteMultipartUpload>')
  })

  it('multipart complete yang dibalas 200 berisi Error tetap dianggap gagal', async () => {
    stubFetch(() => new Response('<Error><Code>InvalidPart</Code></Error>', { status: 200 }))
    await expect(r2.multipart!.complete('ws/besar.mp4', 'up-123', [{ partNumber: 1, etag: 'x' }])).rejects.toThrow('InvalidPart')
  })

  it('AWS S3 memakai virtual-host', async () => {
    const aws = getStorage({ driver: 's3', endpoint: 'https://s3.ap-southeast-1.amazonaws.com', region: 'ap-southeast-1', bucket: 'posmed', accessKeyId: 'A', secretAccessKey: 'B', pathStyle: false })
    stubFetch(() => new Response(null, { status: 200 }))
    await aws.delete('ws/a.mp4')
    const url = new URL(calls[0]!.url)
    expect(url.origin + url.pathname).toBe('https://posmed.s3.ap-southeast-1.amazonaws.com/ws/a.mp4')
  })
})
