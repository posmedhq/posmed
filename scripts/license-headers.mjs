// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Adds the license header to every git-tracked source file, or checks it with --check (used by
// `pnpm lint`). The copyright holder's name is read from the "Copyright" line in NOTICE, the only place the name
// is written, so if the holder changes, just update NOTICE and run this script again.
//
//   node scripts/license-headers.mjs          add missing headers, update ones that differ
//   node scripts/license-headers.mjs --check  exit with code 1 if any file lacks the correct header
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const SPDX = 'SPDX-License-Identifier: AGPL-3.0-or-later'
const check = process.argv.includes('--check')

const notice = readFileSync('NOTICE', 'utf8')
const copyright = /^Copyright \(c\) .+$/m.exec(notice)?.[0]
if (!copyright || copyright.includes('{{')) {
  console.error('[license] Baris "Copyright (c) <tahun> <pemegang>" di NOTICE belum diisi.')
  process.exit(1)
}

// Folders and files that get no header: generated output, data, assets, and private documents.
const SKIP = [/^server\/db\/migrations\//, /^docs\//, /^spikes\//, /^public\//, /^branding\//, /^test\/fixtures\//, /^i18n\//, /\.d\.ts$/]

const STYLES = {
  line: lines => lines.map(l => `// ${l}`).join('\n'),
  vue: lines => ['<!--', ...lines.map(l => `  ${l}`), '-->'].join('\n'),
  css: lines => ['/*', ...lines.map(l => ` * ${l}`), ' */'].join('\n'),
  hash: lines => lines.map(l => `# ${l}`).join('\n'),
}
const styleOf = (file) => {
  if (/\.(ts|mts|mjs|js)$/.test(file)) return 'line'
  if (file.endsWith('.vue')) return 'vue'
  if (file.endsWith('.css')) return 'css'
  if (file.endsWith('.sh')) return 'hash'
  return null
}

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n').filter(f => f && styleOf(f) && !SKIP.some(r => r.test(f)))

const missing = []
for (const file of files) {
  const style = styleOf(file)
  const header = STYLES[style]([SPDX, copyright])
  const text = readFileSync(file, 'utf8')
  // The shebang has to stay on the first line.
  const shebang = text.startsWith('#!') ? text.slice(0, text.indexOf('\n') + 1) : ''
  const body = text.slice(shebang.length)
  if (body.startsWith(`${header}\n`)) continue
  missing.push(file)
  if (check) continue
  // An old header with a different holder is replaced (same line count), otherwise the header is added on top.
  const n = header.split('\n').length
  const lines = body.split('\n')
  const head = lines.slice(0, n).join('\n')
  const hasOld = head.includes(SPDX) && head.includes('Copyright (c)')
  const rest = hasOld ? lines.slice(lines[n] === '' ? n + 1 : n).join('\n') : body
  writeFileSync(file, `${shebang}${header}\n\n${rest}`)
}

if (check && missing.length) {
  console.error(`[license] ${missing.length} file tanpa header lisensi yang benar, jalankan: node scripts/license-headers.mjs`)
  for (const f of missing.slice(0, 20)) console.error(`  ${f}`)
  process.exit(1)
}
if (!check) console.log(`[license] ${missing.length} file diberi header, ${files.length} file diperiksa.`)
