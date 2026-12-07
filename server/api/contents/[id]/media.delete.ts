// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { deletableMedia, purgeMedia } from '../../../publishing/retention'

// Deletes the files of one post now (video, photos, cover) to free up storage, without waiting for retention.
// The post, its status, thumbnail and links to the platform posts stay. Refused while anything is still waiting to
// post. A failed target can no longer be retried afterwards, the page asks for confirmation first.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  const id = getRouterParam(event, 'id') ?? ''
  const db = getDb(event)
  const [item] = await deletableMedia(db, ctx.workspace.id, { contentId: id })
  if (!item) throw apiError(409, 'media_not_deletable')
  await purgeMedia(db, item, fileRemover(event), Date.now(), 'manual')
  return { deleted: true }
})
