// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// 2FA status for the "Keamanan" page.
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event)
  const row = await loadMfa(getDb(event), auth.user.id)
  const enabled = Boolean(row?.enabledAt)
  const codes = enabled && row?.backupCodesJson ? (JSON.parse(row.backupCodesJson) as string[]).length : 0
  return { enabled, enabledAt: row?.enabledAt ?? null, backupCodesLeft: codes }
})
