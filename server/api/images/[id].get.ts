// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { images } from '../../db/schema'

// Serves profile photos and brand logos. IDs are random and image bytes never change (a new image always gets a
// new ID), so the browser can keep them for a long time.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[\w-]{16,64}$/.test(id)) throw apiError(404, 'not_found')
  const [row] = await getDb(event).select().from(images).where(eq(images.id, id)).limit(1)
  if (!row) throw apiError(404, 'not_found')
  setResponseHeaders(event, {
    'content-type': row.mime,
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
  })
  return Uint8Array.from(atob(row.data), c => c.charCodeAt(0))
})
