// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// On CE Docker the first request waits for migrations to finish. On Workers it passes straight through.
export default defineEventHandler(async () => {
  await ensureDbReady()
})
