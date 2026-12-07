// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { createReadStream } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

// PUT part or all of a file with an exact Content-Length. fetch with a stream uses chunked transfer, which
// S3 presigned URLs and the Posmed server disk reject, so this uses node:http directly. Returns the ETag header.
export function putFile(url: string, headers: Record<string, string>, file: string, start: number, end: number, onProgress?: (bytes: number) => void): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const length = end - start
    const req = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { method: 'PUT', headers: { ...headers, 'content-length': String(length) } }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        if ((res.statusCode ?? 0) >= 300) reject(new Error(`Upload failed: ${res.statusCode} ${Buffer.concat(chunks).toString('utf8').slice(0, 300)}`))
        else resolve((res.headers.etag as string | undefined) ?? null)
      })
    })
    req.on('error', reject)
    const stream = createReadStream(file, { start, end: end - 1 })
    if (onProgress) stream.on('data', c => onProgress(c.length))
    stream.on('error', reject)
    stream.pipe(req)
  })
}
