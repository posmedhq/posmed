// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Threads has its own host, App ID and secret even though it's created in the same Meta app.
// Only the connection test ("Tes koneksi") for now, the connect flow comes in its own phase.
import type { CredentialTestResult } from './types'

// An app token (client credentials) is only issued when the Threads App ID and secret match. Tokens start with TH|.
export async function testThreadsCredentials(appId: string, appSecret: string): Promise<CredentialTestResult> {
  try {
    const url = new URL('https://graph.threads.com/oauth/access_token')
    url.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: 'client_credentials' }).toString()
    const res = await fetch(url)
    const data = await res.json().catch(() => ({})) as { access_token?: string, error?: { message?: string, code?: number } }
    if (data.access_token) return { ok: true }
    if (data.error?.code === 1 || data.error?.code === 101 || res.status === 400) return { ok: false, reason: 'invalid_client', detail: data.error?.message ?? `HTTP ${res.status}` }
    return { ok: false, reason: 'unexpected', detail: data.error?.message ?? `HTTP ${res.status}` }
  }
  catch (err) {
    return { ok: false, reason: 'unreachable', detail: err instanceof Error ? err.message : 'fetch failed' }
  }
}
