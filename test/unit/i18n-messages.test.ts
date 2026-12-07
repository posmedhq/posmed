// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { baseCompile } from '@intlify/message-compiler'

// Every message has to compile in vue-i18n. Characters like @ are parsed as a linked message and cause a
// 500 error page unless written as {'@'}. This catches them before they reach the browser.
function messages(obj: unknown, path = ''): [string, string][] {
  if (typeof obj === 'string') return [[path, obj]]
  if (Array.isArray(obj)) return obj.flatMap((v, i) => messages(v, `${path}[${i}]`))
  if (obj && typeof obj === 'object') return Object.entries(obj).flatMap(([k, v]) => messages(v, path ? `${path}.${k}` : k))
  return []
}

describe.each(['id', 'en'])('teks bahasa %s', (locale) => {
  const data = JSON.parse(readFileSync(join(import.meta.dirname, `../../i18n/locales/${locale}.json`), 'utf8'))

  it('semua teks bisa di-compile vue-i18n', () => {
    const broken: string[] = []
    for (const [key, text] of messages(data)) {
      baseCompile(text, { onError: err => broken.push(`${key}: ${err.message}`) })
    }
    expect(broken).toEqual([])
  })
})
