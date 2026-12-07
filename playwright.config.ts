// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { defineConfig } from '@playwright/test'

// e2e tests for the auth flow on the Node build (run `pnpm build:node` first). The server starts with a fresh
// database every time, so the flow begins at /setup. Locally it uses the installed Chrome, in CI Playwright's Chromium.
const PORT = 3200

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  // No retries: the suite is one serial flow on a single database, so a retry starts over from /setup on a database
  // that already has an owner and fails for an unrelated reason, hiding the real error.
  retries: 0,
  // CI runners are a lot slower than a laptop at the image work (resizing, thumbnails) some steps wait on.
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.CI ? undefined : 'chrome',
    locale: 'id-ID',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(PORT), HOST: '127.0.0.1' },
  },
})
