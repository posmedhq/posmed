// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Checks that a build matches its edition: a CE build must not contain cloud layer code,
// and a cloud build with the fake layer must contain it.
// Usage: node scripts/check-edition-build.mjs <ce|cloud>
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const expected = process.argv[2]
const MARKER = 'cloudFixture'
const OUTPUT = '.output'

if (!['ce', 'cloud'].includes(expected)) {
  console.error('Pemakaian: node scripts/check-edition-build.mjs <ce|cloud>')
  process.exit(2)
}
if (!existsSync(OUTPUT)) {
  console.error(`Folder ${OUTPUT} tidak ada. Jalankan build dulu.`)
  process.exit(2)
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* files(path)
    else if (/\.(m?js|json)$/.test(name)) yield path
  }
}

const found = [...files(OUTPUT)].filter(path => readFileSync(path, 'utf8').includes(MARKER))

if (expected === 'ce' && found.length > 0) {
  console.error(`Build CE berisi kode layer cloud:\n${found.join('\n')}`)
  process.exit(1)
}
if (expected === 'cloud' && found.length === 0) {
  console.error('Build cloud tidak berisi kode layer cloud tiruan.')
  process.exit(1)
}
console.log(`Build ${expected} sesuai. File berisi kode layer cloud: ${found.length}.`)
