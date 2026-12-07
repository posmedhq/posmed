// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { planLimits } from '../db/schema'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  let database = 'ok'
  try {
    const rows = await getDb(event).select({ plan: planLimits.plan }).from(planLimits).where(eq(planLimits.plan, 'ce'))
    if (rows.length !== 1) database = 'belum dimigrasi'
  }
  catch (err) {
    console.error('[posmed] health database', err)
    database = 'error'
  }
  if (database !== 'ok') setResponseStatus(event, 503)
  return { status: database === 'ok' ? 'ok' : 'degraded', edition: config.edition, version: config.version, database }
})
