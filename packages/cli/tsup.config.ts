// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { defineConfig } from 'tsup'

// A single ESM file for npx. The server's MP4 parser is bundled in, so `posmed validate` applies the same rules
// as the server without ffprobe.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: 'esm',
  target: 'node20',
  platform: 'node',
  outExtension: () => ({ js: '.mjs' }),
  banner: { js: '#!/usr/bin/env node' },
  clean: true,
  noExternal: [/server\/media/],
})
