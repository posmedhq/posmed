// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// API keys only work under /api/v1. Internal dashboard routes in server/api must not read API keys, so
// outside clients don't depend on routes whose shape can change at any time along with the UI.
const ROOT = join(__dirname, '../../server/api')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

describe('batas API publik dan internal', () => {
  it('hanya route /api/v1 yang memakai API key', () => {
    const offenders = files(ROOT)
      .filter(f => !relative(ROOT, f).startsWith('v1/'))
      .filter(f => /apiKeyFromRequest|requireApiKey/.test(readFileSync(f, 'utf8')))
      .map(f => relative(ROOT, f))
    expect(offenders).toEqual([])
  })

  it('setiap route /api/v1 memakai API key, kecuali spesifikasi OpenAPI', () => {
    const missing = files(join(ROOT, 'v1'))
      .filter(f => !f.endsWith('openapi.json.get.ts'))
      .filter(f => !/requireApiKey\(event\)/.test(readFileSync(f, 'utf8')))
      .map(f => relative(ROOT, f))
    expect(missing).toEqual([])
  })
})
