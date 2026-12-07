// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Unknown API endpoints get a JSON 404 instead of an HTML page, so API clients and the CLI can tell a wrong
// endpoint apart from other errors.
export default defineEventHandler((event) => {
  throw createError({
    statusCode: 404,
    statusMessage: 'Not Found',
    data: { error: 'not_found', path: event.path },
  })
})
