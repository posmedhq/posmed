// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { defineConfig } from 'drizzle-kit'

// Core migrations. wrangler reads the same folder for D1, and the Posmed runner reads it for libSQL.
export default defineConfig({
  dialect: 'sqlite',
  schema: './server/db/schema/index.ts',
  out: './server/db/migrations',
  breakpoints: true,
})
