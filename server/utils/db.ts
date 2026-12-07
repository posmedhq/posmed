// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { useDriverDb } from '#db-driver'
import type { Db } from '../db/types'

export { batch, changes, isUniqueViolation, scoped } from '../db/helpers'
export type { Db } from '../db/types'

// Single entry point to the database for all editions. On Workers it needs the event to read the D1 binding.
export function getDb(event?: H3Event): Db {
  return useDriverDb(event)
}
