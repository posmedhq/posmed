// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, inArray } from 'drizzle-orm'
import { contents, jobs, notifications, targetEvents, targets } from '../db/schema'
import type { Db } from '../db/types'
import { batch } from '../db/helpers'
import { parsePhotos } from '../../shared/photos'
import type { RemoveFile } from './retention'

// Deletes one piece of content with its targets, jobs and event history. Deleted explicitly because foreign keys
// aren't enforced on libsql (Docker) while D1 does enforce them, and the result should be the same on both editions.
// Old notifications stay, without a link to the content. Its files (video, cover, photos, thumbnail) are deleted from
// storage right away when the caller passes `remove`, so the space frees up immediately. Without it they're left
// for the upload cleanup, which removes unused files a few days after upload.
//
// Refused if any target is currently sending, so we don't cut an upload off midway. Posts that already went live
// stay on the platform.
export type DeleteContentResult = { ok: true } | { ok: false, status: number, code: string }

export async function deleteContent(db: Db, workspaceId: string, contentId: string, remove?: RemoveFile): Promise<DeleteContentResult> {
  const [content] = await db.select({ id: contents.id, storageRef: contents.storageRef, videoPath: contents.videoPath, coverPath: contents.coverPath, thumbPath: contents.thumbPath, mediaJson: contents.mediaJson }).from(contents).where(and(eq(contents.id, contentId), eq(contents.workspaceId, workspaceId))).limit(1)
  if (!content) return { ok: false, status: 404, code: 'not_found' }
  const list = await db.select({ id: targets.id, status: targets.status }).from(targets).where(eq(targets.contentId, contentId))
  if (list.some(t => t.status === 'publishing')) return { ok: false, status: 409, code: 'content_publishing' }
  const ids = list.map(t => t.id)
  await batch(db, [
    ...(ids.length
      ? [
          db.delete(jobs).where(inArray(jobs.targetId, ids)),
          db.delete(targetEvents).where(inArray(targetEvents.targetId, ids)),
          db.update(notifications).set({ targetId: null }).where(inArray(notifications.targetId, ids)),
          db.delete(targets).where(inArray(targets.id, ids)),
        ]
      : []),
    db.update(notifications).set({ contentId: null }).where(eq(notifications.contentId, contentId)),
    db.delete(contents).where(eq(contents.id, contentId)),
  ] as unknown as Parameters<typeof batch>[1])
  if (remove) {
    const keys = [content.videoPath, content.coverPath, content.thumbPath, ...parsePhotos(content.mediaJson).flatMap(p => [p.key, ...(p.ig ? [p.ig.key] : [])])]
    for (const key of new Set(keys.filter((k): k is string => !!k))) {
      // The rows are already gone, so a file that fails to delete is left for the upload cleanup.
      await remove(workspaceId, content.storageRef, key).catch(err => console.error('[posmed] hapus file postingan gagal', key, err instanceof Error ? err.message : err))
    }
  }
  return { ok: true }
}
