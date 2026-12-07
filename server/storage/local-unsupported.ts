// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stand-in for the disk driver in the Workers build, which has no filesystem. See the #storage-local alias.
import type { LocalStorageConfig, StorageDriver } from './types'

export function createLocalStorage(_config: LocalStorageConfig): StorageDriver {
  throw new Error('Penyimpanan disk server hanya tersedia di CE Docker. Di Workers pakai R2, S3, B2, atau MinIO.')
}
