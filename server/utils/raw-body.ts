// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'

// Reads a small raw upload body (cover, photo, thumbnail), refusing it from Content-Length before anything is
// buffered. readRawBody keeps the whole body in memory, so an oversized or chunked request could exhaust it on Node.
// Returns null when the body is missing, and throws a field error when it's too large.
export async function readSmallBody(event: H3Event, maxBytes: number, field: string, tooLarge: string): Promise<Uint8Array | null> {
  const declared = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isFinite(declared) || declared <= 0) return null
  if (declared > maxBytes) throw apiError(422, 'invalid_input', { fields: { [field]: tooLarge } })
  const body = await readRawBody(event, false).catch(() => undefined)
  if (!body?.length) return null
  if (body.length > maxBytes) throw apiError(422, 'invalid_input', { fields: { [field]: tooLarge } })
  return new Uint8Array(body)
}
