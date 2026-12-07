// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Single entry point to storage. Per-workspace config (the storage_configs table) was added in Phase 1,
// this only picks the driver from an already resolved config.
import { createLocalStorage } from '#storage-local'
import { createS3Storage } from './s3'
import type { StorageConfig, StorageDriver } from './types'

export type { S3StorageConfig, StorageConfig, StorageDriver, StorageObject } from './types'

export function getStorage(config: StorageConfig): StorageDriver {
  return config.driver === 's3' ? createS3Storage(config) : createLocalStorage(config)
}
