// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Server for the e2e tests: the Node build with a fresh database in .data/e2e.db.
import { rmSync } from 'node:fs'
import { spawn } from 'node:child_process'

for (const suffix of ['', '-wal', '-shm']) rmSync(`.data/e2e.db${suffix}`, { force: true })
rmSync('.data/e2e-media', { recursive: true, force: true })
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, POSMED_DATABASE_URL: 'file:.data/e2e.db', POSMED_STORAGE_DIR: '.data/e2e-media', PASSWORD_PEPPER: 'e2e-pepper', POSMED_WEBHOOK_ALLOW_PRIVATE: '1', ENCRYPTION_KEY: 'ZTJlLWtleS1wb3NtZWQtdWppLWUyZS0xMjM0NTY3OCE=' },
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.on('exit', code => process.exit(code ?? 0))
