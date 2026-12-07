// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { openApiSpec } from '../../openapi/spec'

// OpenAPI spec for the public API, no API key needed, so the /docs page, client generators, and agents can read it.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'public, max-age=300')
  return openApiSpec(useRuntimeConfig(event).public.version as string, publicOrigin(event))
})
