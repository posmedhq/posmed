// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { deletableMedia, purgeMedia } from '../../publishing/retention'

// "Hapus file yang sudah tayang" in Pengaturan › Penyimpanan. Deletes the files of every post that is fully done
// right away. Posts with a failed target keep their file so they can still be retried. Up to 500 per call, the page
// calls again while `remaining` is true.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const db = getDb(event)
  const items = await deletableMedia(db, ctx.workspace.id, { onlyPublished: true })
  const remove = fileRemover(event)
  let deleted = 0
  for (const item of items) {
    try {
      await purgeMedia(db, item, remove, Date.now(), 'purge')
      deleted++
    }
    catch (err) {
      console.error('[posmed] hapus file gagal', item.id, err instanceof Error ? err.message : err)
    }
  }
  return { deleted, remaining: items.length === 500 }
})
