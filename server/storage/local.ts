// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Server disk driver, CE Docker only. Included in the build via the #storage-local alias in nuxt.config,
// so node:fs code stays out of the Workers bundle. Files are served to platforms through a Posmed endpoint (Phase 1).
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { assertSafeKey, type LocalStorageConfig, type StorageBody, type StorageDriver } from './types'

export function createLocalStorage(config: LocalStorageConfig): StorageDriver {
  const root = resolve(config.root)

  function pathOf(key: string): string {
    const full = resolve(join(root, assertSafeKey(key)))
    if (full !== root && !full.startsWith(root + sep)) throw new Error('Kunci file keluar dari folder penyimpanan.')
    return full
  }

  function toNodeStream(body: StorageBody): Readable {
    if (typeof body === 'string') return Readable.from([Buffer.from(body)])
    if (body instanceof ArrayBuffer) return Readable.from([Buffer.from(body)])
    if (body instanceof Uint8Array) return Readable.from([Buffer.from(body)])
    return Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>)
  }

  return {
    kind: 'local',
    async put(key, body) {
      const target = pathOf(key)
      await mkdir(dirname(target), { recursive: true })
      // Written to a temp file and then renamed, so a half-written file is never read.
      const temp = `${target}.uploading-${Date.now()}`
      try {
        await pipeline(toNodeStream(body), createWriteStream(temp))
        await rename(temp, target)
      }
      catch (err) {
        await rm(temp, { force: true })
        throw err
      }
    },
    async get(key) {
      const file = pathOf(key)
      const info = await stat(file).catch(() => null)
      if (!info?.isFile()) return null
      const stream = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>
      return new Response(stream, { headers: { 'content-length': String(info.size) } })
    },
    async head(key) {
      const info = await stat(pathOf(key)).catch(() => null)
      return info?.isFile() ? { size: info.size } : null
    },
    async delete(key) {
      await rm(pathOf(key), { force: true })
    },
    async presignPut() {
      return null
    },
    async presignGet() {
      return null
    },
    async getRangeStream(key, offset, length) {
      const file = pathOf(key)
      if (!(await stat(file).catch(() => null))?.isFile()) throw new Error('File tidak ditemukan di penyimpanan.')
      return Readable.toWeb(createReadStream(file, { start: offset, end: offset + length - 1 })) as ReadableStream<Uint8Array>
    },
    async getRange(key, offset, length) {
      const handle = await open(pathOf(key), 'r')
      try {
        const buf = new Uint8Array(length)
        const { bytesRead } = await handle.read(buf, 0, length, offset)
        return buf.subarray(0, bytesRead)
      }
      finally {
        await handle.close()
      }
    },
    // Large files to disk are streamed through a Posmed route, so no multipart is needed.
    multipart: null,
  }
}
