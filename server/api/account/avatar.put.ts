// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { images, users } from '../../db/schema'

// Replaces the signed-in user's profile photo. The old photo is deleted in the same batch.
export default defineEventHandler(async (event) => {
  const auth = await requireOwnSession(event)
  const db = getDb(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const image = parseImageInput(body.image)
  if (!image) throw apiError(422, 'invalid_input', { fields: { image: 'invalid_image' } })
  const [row] = await db.select({ old: users.avatarImageId }).from(users).where(eq(users.id, auth.user.id)).limit(1)
  const imageId = newImageId()
  await batch(db, [
    db.insert(images).values(imageValues(imageId, image, auth.user.id)),
    db.update(users).set({ avatarImageId: imageId }).where(eq(users.id, auth.user.id)),
    ...(row?.old ? [deleteImageQuery(db, row.old)] : []),
  ])
  return { avatarUrl: imageUrl(imageId) }
})
