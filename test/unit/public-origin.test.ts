// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

// publicOrigin uses readEnv and getRequestURL from Nitro auto-imports, so both are provided here.
vi.stubGlobal('getRequestURL', (event: { _url: string }) => new URL(event._url))
const { publicOrigin, readEnv } = await import('../../server/utils/env')
vi.stubGlobal('readEnv', readEnv)

const event = (opts: { env?: Record<string, string>, cfUrl?: string, url?: string }) => ({
  _url: opts.url ?? 'http://127.0.0.1:3000/api/x',
  context: { cloudflare: { env: opts.env ?? {}, ...(opts.cfUrl ? { url: new URL(opts.cfUrl) } : {}) } },
}) as unknown as H3Event

describe('alamat publik', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('POSMED_PUBLIC_URL diutamakan', () => {
    expect(publicOrigin(event({ env: { POSMED_PUBLIC_URL: 'https://app.posmed.id/' }, cfUrl: 'https://uji.posmed.web.id/x' }))).toBe('https://app.posmed.id')
  })

  it('di Workers memakai URL request asli, termasuk https', () => {
    expect(publicOrigin(event({ cfUrl: 'https://uji.posmed.web.id/api/workspaces/invites' }))).toBe('https://uji.posmed.web.id')
  })

  it('di Node memakai alamat request', () => {
    expect(publicOrigin(event({ url: 'http://localhost:3000/api/x' }))).toBe('http://localhost:3000')
  })
})
