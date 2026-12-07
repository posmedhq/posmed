// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { FetchError, ofetch } from 'ofetch'
import { CliError, type Config } from './config'

// Thin client for /api/v1. Server errors are turned into a CliError carrying the code and the invalid fields.

export type Api = <T = Record<string, unknown>>(path: string, opts?: { method?: string, body?: unknown, query?: Record<string, unknown>, raw?: { data: Uint8Array, type: string } }) => Promise<T>

export function createApi(config: Config): Api {
  const client = ofetch.create({ baseURL: `${config.url}/api/v1`, headers: { 'authorization': `Bearer ${config.key}`, 'user-agent': 'posmed-cli' }, retry: 0 })
  const send = <T>(path: string, opts: Parameters<Api>[1] = {}) => client<T>(path, {
    method: opts.method ?? 'GET',
    query: opts.query,
    ...(opts.raw
      ? { body: opts.raw.data, headers: { 'content-type': opts.raw.type } }
      : opts.body === undefined ? {} : { body: opts.body as Record<string, unknown> }),
  })
  return async <T>(path: string, opts: Parameters<Api>[1] = {}) => {
    // Over the rate limit the server says how long to wait. Wait and try again, up to three times, so a batch run
    // from cron or CI slows down instead of failing.
    for (let attempt = 0; ; attempt++) {
      try {
        return await send<T>(path, opts)
      }
      catch (err) {
        const wait = err instanceof FetchError && err.response?.status === 429 ? Number(err.response.headers.get('retry-after')) || 5 : 0
        if (!wait || attempt >= 3) throw toCliError(err)
        process.stderr.write(`Rate limit reached, waiting ${Math.min(wait, 60)}s\n`)
        await new Promise(resolve => setTimeout(resolve, Math.min(wait, 60) * 1000))
      }
    }
  }
}

export function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err
  if (err instanceof FetchError) {
    const data = err.data as { data?: { code?: string, fields?: Record<string, string> } } | undefined
    const code = data?.data?.code
    if (code) {
      const fields = data?.data?.fields
      const detail = fields ? ` (${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join(', ')})` : ''
      return new CliError(code, `${MESSAGES[code] ?? code}${detail}`, data?.data)
    }
    if (!err.response) return new CliError('network', `Cannot reach the server: ${err.message}`)
    return new CliError(`http_${err.response.status}`, `Server answered ${err.response.status} ${err.response.statusText}`)
  }
  return new CliError('unknown', err instanceof Error ? err.message : String(err))
}

const MESSAGES: Record<string, string> = {
  invalid_api_key: 'The API key is wrong or revoked',
  api_not_in_plan: 'This plan has no API access',
  brand_not_found: 'Brand not found',
  brand_not_allowed: 'This API key is limited to another brand',
  not_found: 'Not found',
  invalid_input: 'Invalid input',
  storage_not_configured: 'Storage is not set up yet, open Settings › Storage in Posmed',
  storage_not_verified: 'Storage has not passed the read-write test, open Settings › Storage in Posmed',
  target_locked: 'This target was already sent and cannot change',
  invalid_transition: 'Not possible in the current status',
  rate_limited: 'Too many requests for this API key, try again in a minute',
  time_in_past: 'The time is in the past',
  time_too_far: 'The time is beyond the schedule horizon of this plan',
  media_deleted: 'The media file was removed by retention',
  content_publishing: 'A target is being sent right now, try again in a minute',
  no_platform_accepts: 'No account in the brand accepts this media',
}
