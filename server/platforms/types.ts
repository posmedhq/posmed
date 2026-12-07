// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Result of a platform app connection test ("Tes koneksi"), no social account login needed.
export type CredentialTestResult = { ok: true } | { ok: false, reason: 'invalid_client' | 'unreachable' | 'unexpected', detail: string }
