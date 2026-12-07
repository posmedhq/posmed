// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { users } from '../../db/schema'

export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const [row] = await db.select({ old: users.avatarImageId }).from(users).where(eq(users.id, auth.user.id)).limit(1)
  if (row?.old) {
    await batch(db, [
      db.update(users).set({ avatarImageId: null }).where(eq(users.id, auth.user.id)),
      deleteImageQuery(db, row.old),
    ])
  }
  return { ok: true }
})
