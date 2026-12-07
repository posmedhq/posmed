// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { open, readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { checkPlatforms, Mp4Error, probeMp4, type Mp4Info, type PlatformCheck } from '../../../server/media/mp4'
import type { Api } from './api'
import { CliError, type Config } from './config'
import { putFile } from './http-put'

// Upload videos, covers, and photos to Posmed via /api/v1/uploads, and check videos locally with the same MP4 parser
// as the server.

export type Checks = Record<string, PlatformCheck>

const notFound = (file: string) => (): never => {
  throw new CliError('file_not_found', `File not found: ${file}`)
}

const MP4_ERRORS: Record<string, string> = {
  not_mp4: 'Not an MP4 file',
  no_moov: 'The MP4 has no moov box, the export did not finish',
  truncated: 'The MP4 is cut off, the file is incomplete',
  corrupt: 'The MP4 header is damaged',
  moov_too_large: 'The MP4 header is too large to read',
}

export async function probeFile(file: string): Promise<{ info: Mp4Info, checks: Checks }> {
  const { size } = await stat(file).catch(notFound(file))
  const handle = await open(file, 'r')
  try {
    const info = await probeMp4({
      size,
      readAt: async (offset, length) => {
        const buf = new Uint8Array(Math.max(0, Math.min(length, size - offset)))
        const { bytesRead } = await handle.read(buf, 0, buf.length, offset)
        return buf.subarray(0, bytesRead)
      },
    })
    return { info, checks: checkPlatforms(info) }
  }
  catch (err) {
    if (err instanceof Mp4Error) throw new CliError(err.code, MP4_ERRORS[err.code] ?? `Not a readable MP4 (${err.code})`)
    throw err
  }
  finally {
    await handle.close()
  }
}

interface Plan {
  id: string
  mode: 'single' | 'multipart' | 'local'
  url?: string
  headers: Record<string, string>
  parts?: { part_number: number, url: string }[]
  part_size?: number
}

export interface UploadResult { id: string, status: string, error_code: string | null, checks: Checks | null, info: Record<string, unknown> | null }

export async function uploadVideo(api: Api, config: Config, file: string, onProgress?: (done: number, total: number) => void): Promise<UploadResult> {
  const { size } = await stat(file)
  const plan = await api<Plan>('/uploads', { method: 'POST', body: { filename: basename(file), size, content_type: 'video/mp4' } })
  let done = 0
  const progress = (n: number) => {
    done += n
    onProgress?.(done, size)
  }
  try {
    if (plan.mode === 'multipart') {
      const partSize = plan.part_size!
      const parts: { part_number: number, etag: string }[] = []
      for (const p of plan.parts!) {
        const start = (p.part_number - 1) * partSize
        const etag = await putFile(p.url, plan.headers, file, start, Math.min(size, start + partSize), progress)
        if (!etag) throw new CliError('upload_failed', 'Storage did not return an ETag. Check the bucket CORS settings expose the ETag header.')
        parts.push({ part_number: p.part_number, etag })
      }
      return (await api<{ upload: UploadResult }>(`/uploads/${plan.id}/complete`, { method: 'POST', body: { parts } })).upload
    }
    // The server disk receives files through Posmed itself, so it needs the API key too.
    const headers = plan.mode === 'local' ? { ...plan.headers, authorization: `Bearer ${config.key}` } : plan.headers
    await putFile(plan.url!, headers, file, 0, size, progress)
    return (await api<{ upload: UploadResult }>(`/uploads/${plan.id}/complete`, { method: 'POST' })).upload
  }
  catch (err) {
    // Clean up uploads that fail halfway, so they don't eat storage.
    await api(`/uploads/${plan.id}`, { method: 'DELETE' }).catch(() => {})
    throw err
  }
}

const IMAGE_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }

export function imageType(file: string) {
  return IMAGE_TYPES[file.split('.').pop()!.toLowerCase()] ?? null
}

export async function uploadImage(api: Api, file: string, kind: 'cover' | 'photo'): Promise<{ id: string, width: number, height: number }> {
  const type = imageType(file)
  if (!type || (kind === 'photo' && type !== 'image/jpeg')) throw new CliError('image_type', kind === 'photo' ? `Photos must be JPEG: ${file}` : `Covers must be JPEG or PNG: ${file}`)
  const data = await readFile(file).catch(notFound(file))
  return await api(`/uploads/${kind}`, { method: 'POST', raw: { data, type } })
}
