// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { workspaces } from '../../db/schema'

// Rename and change the time zone of the active workspace. Workspace owner only. ID and slug don't change.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const set: { name?: string, timezone?: string } = {}
  const fields: Record<string, string> = {}
  if ('name' in body) {
    const name = cleanText(body.name, 100)
    if (name) set.name = name
    else fields.name = 'required'
  }
  if ('timezone' in body) {
    const timezone = validTimezone(body.timezone)
    if (timezone) set.timezone = timezone
    else fields.timezone = 'invalid_timezone'
  }
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  if (Object.keys(set).length) await getDb(event).update(workspaces).set(set).where(eq(workspaces.id, ctx.workspace.id))
  return { ok: true }
})
