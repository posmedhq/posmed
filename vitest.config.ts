// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // Same as the Node build aliases in nuxt.config.
    alias: {
      '#storage-local': fileURLToPath(new URL('./server/storage/local.ts', import.meta.url)),
    },
  },
  test: {
    include: ['test/unit/**/*.test.ts', 'test/db/**/*.test.ts', 'packages/cli/test/**/*.test.ts'],
    testTimeout: 30_000,
  },
})
