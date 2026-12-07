// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../db/schema'

// Change display name and language. Changing email comes later, together with email verification.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const set: { name?: string, locale?: 'id' | 'en' } = {}
  const fields: Record<string, string> = {}
  if ('name' in body) {
    const name = cleanText(body.name, 100)
    if (name) set.name = name
    else fields.name = 'required'
  }
  if ('locale' in body) {
    const locale = validLocale(body.locale)
    if (locale) set.locale = locale
    else fields.locale = 'required'
  }
  if (Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  if (Object.keys(set).length) await getDb(event).update(users).set(set).where(eq(users.id, auth.user.id))
  return { ok: true }
})
