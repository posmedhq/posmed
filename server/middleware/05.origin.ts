// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Data-changing API requests coming from a page on another domain are rejected. The session cookie is already
// sameSite=lax, this is a second layer. Requests without an Origin header (CLI, other servers with an API key) pass.
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export default defineEventHandler((event) => {
  if (SAFE.has(event.method) || !event.path.startsWith('/api/')) return
  const origin = getRequestHeader(event, 'origin')
  if (!origin) return
  let host: string
  try {
    host = new URL(origin).host
  }
  catch {
    throw apiError(403, 'bad_origin')
  }
  if (host !== getRequestHost(event, { xForwardedHost: readEnv(event, 'POSMED_TRUST_PROXY') === '1' })) throw apiError(403, 'bad_origin')
})
