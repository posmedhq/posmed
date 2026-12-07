// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate } from '@scalar/openapi-parser'
import { openApiSpec, specOperations } from '../../server/openapi/spec'

// Every route in server/api/v1 must be listed in the OpenAPI spec, and vice versa, so /docs, the CLI, and MCP don't
// fall behind the actual API.
const ROOT = join(__dirname, '../../server/api/v1')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

function routeOf(file: string) {
  const rel = relative(ROOT, file).replace(/\.ts$/, '')
  const match = /^(.*)\.(get|post|put|patch|delete)$/.exec(rel)
  if (!match) throw new Error(`Route tanpa method: ${rel}`)
  const path = `/${match[1]}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, '{$1}')
  return `${match[2]!.toUpperCase()} ${path || '/'}`
}

describe('OpenAPI', () => {
  it('mencantumkan setiap route /api/v1, tidak lebih dan tidak kurang', () => {
    const routes = files(ROOT).map(routeOf).sort()
    expect(specOperations().sort()).toEqual(routes)
  })

  it('valid sebagai OpenAPI 3.1', async () => {
    const res = await validate(openApiSpec('0.0.0', 'https://posmed.contoh.id'))
    expect(res.errors ?? []).toEqual([])
    expect(res.valid).toBe(true)
  })

  it('setiap operasi punya operationId unik dan respons error memakai komponen yang ada', () => {
    const spec = openApiSpec('0.0.0')
    const ids = Object.values(spec.paths).flatMap(ops => Object.values(ops).map(op => (op as { operationId: string }).operationId))
    expect(new Set(ids).size).toBe(ids.length)
    const text = JSON.stringify(spec)
    for (const [, name] of text.matchAll(/#\/components\/responses\/(\w+)/g)) expect(spec.components.responses).toHaveProperty(name!)
    for (const [, name] of text.matchAll(/#\/components\/schemas\/(\w+)/g)) expect(spec.components.schemas).toHaveProperty(name!)
  })
})
