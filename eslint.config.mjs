// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    ignores: ['spikes/**', 'docs/**'],
  },
  {
    // Core code must not depend on the cloud layer. Cloud behavior plugs in through extension points.
    ignores: ['test/fixtures/cloud-layer/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['posmed-cloud', 'posmed-cloud/*', '**/posmed-cloud/**', '**/fixtures/cloud-layer/**'],
          message: 'Kode inti tidak boleh mengimpor layer cloud. Pakai titik sambung.',
        }],
      }],
    },
  },
)
