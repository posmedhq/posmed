// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Files from the server disk via signed URL (see server/utils/media-url.ts), for platforms that download from a
// URL. No login, because the platform's server does the download. Only post photos are served.
export default defineEventHandler(async (event) => {
  const key = (getRouterParam(event, 'key') ?? '').split('/').map(decodeURIComponent).join('/')
  const query = getQuery(event)
  const ok = /^w\/[A-Za-z0-9]+\/p\/[A-Za-z0-9]+\.jpg$/.test(key)
    && await verifyMediaSignature(event, key, Number(query.exp), String(query.sig ?? ''))
  if (!ok) throw apiError(404, 'not_found')
  const workspaceId = key.split('/')[1]!
  const storage = await workspaceStorage(event, workspaceId)
  const file = storage ? await storage.get(key) : null
  if (!file) throw apiError(404, 'not_found')
  setResponseHeaders(event, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' })
  return new Uint8Array(await file.arrayBuffer())
})
