// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Smoke test for the Node build: starts the server, checks a few endpoints, then shuts it down.
// Usage: node scripts/smoke.mjs <ce|cloud>
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'

const expected = process.argv[2] ?? 'ce'
const port = 3000 + Math.floor(Math.random() * 1000)
const base = `http://127.0.0.1:${port}`
// Always start from an empty database, so the /setup check can be repeated.
for (const suffix of ['', '-wal', '-shm']) rmSync(`.data/smoke.db${suffix}`, { force: true })
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { POSMED_DATABASE_URL: 'file:.data/smoke.db', PASSWORD_PEPPER: 'smoke-pepper', ENCRYPTION_KEY: 'c21va2Uta2V5LXBvc21lZC11amktc21va2UtMTIzNCE=', ...process.env, PORT: String(port), HOST: '127.0.0.1' },
  stdio: ['ignore', 'inherit', 'inherit'],
})

const failures = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures.push(name)
}

try {
  let ready = false
  for (let i = 0; i < 40 && !ready; i++) {
    ready = await fetch(`${base}/api/health`).then(() => true, () => false)
    if (!ready) await new Promise(r => setTimeout(r, 250))
  }
  if (!ready) throw new Error('Server tidak menyala dalam 10 detik.')

  const health = await fetch(`${base}/api/health`)
  const body = await health.json()
  check('/api/health 200', health.status === 200, health.status)
  check(`edisi ${expected}`, body.edition === expected, body.edition)
  check('database siap', body.database === 'ok', body.database)

  const missing = await fetch(`${base}/api/tidak-ada`)
  check('endpoint tak dikenal 404', missing.status === 404, missing.status)
  check('endpoint tak dikenal berupa JSON', (missing.headers.get('content-type') ?? '').includes('json'), missing.headers.get('content-type'))

  const fixture = await fetch(`${base}/api/cloud-fixture`)
  check(`route layer cloud ${expected === 'ce' ? 'tidak ada' : 'ada'}`, expected === 'ce' ? fixture.status === 404 : fixture.status === 200, fixture.status)

  const catalog = await fetch(`${base}/dev/ui`)
  check('katalog /dev/ui tidak ada di build produksi', catalog.status === 404, catalog.status)

  // The smoke database is always fresh, so the home page redirects to /setup.
  const home = await fetch(`${base}/`, { redirect: 'manual' })
  check('halaman utama mengarah ke /setup', home.status === 302 && (home.headers.get('location') ?? '').endsWith('/setup'), `${home.status} ${home.headers.get('location')}`)

  const setup = await fetch(`${base}/setup`)
  check('halaman /setup 200', setup.status === 200 && (await setup.text()).includes('Posmed'), setup.status)

  const state = await fetch(`${base}/api/auth/state`).then(r => r.json())
  check('status auth meminta setup', state.setupRequired === true && state.user === null, JSON.stringify(state))

  const sessions = await fetch(`${base}/api/auth/sessions`)
  check('sesi tanpa login 401', sessions.status === 401, sessions.status)
}
catch (err) {
  failures.push(err.message)
  console.error(err.message)
}
finally {
  server.kill()
}

process.exit(failures.length ? 1 : 0)
