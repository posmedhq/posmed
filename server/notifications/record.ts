// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { notifications, systemLogs, type NOTIFICATION_EVENTS } from '../db/schema'
import type { Db } from '../db/types'
import { ulid } from '../utils/ids'
import type { Platform } from '../media/mp4'

// Insert queries for notifications and logs, returned unexecuted so they can join the same batch as the
// target status change. That way a notification is never lost or duplicated even if the worker dies midway.

export type NotificationEvent = typeof NOTIFICATION_EVENTS[number]

export interface NotificationData {
  title?: string | null
  brand?: string | null
  channel?: string | null
  platform?: Platform
  url?: string | null
  errorCode?: string | null
  error?: string | null
  scheduledAt?: number
  targets?: number
  // TikTok inbox: ready-to-copy caption, which reminder this is (1 or 2), and the deadline before it expires.
  caption?: string | null
  reminder?: number
  expiresAt?: number
  // Reconnect deadline (reminder before the token expires). Without it, reauth_required means the token is already
  // dead.
  deadline?: number
  // Pool storage nearly or fully used: MB used, the plan's MB, and the step crossed (80 or 100).
  usedMb?: number
  limitMb?: number
  pct?: number
}

export interface NotificationInput {
  workspaceId: string
  event: NotificationEvent
  brandId?: string | null
  contentId?: string | null
  targetId?: string | null
  data: NotificationData
  now: number
}

export function insertNotification(db: Db, n: NotificationInput) {
  return db.insert(notifications).values({
    id: ulid(n.now),
    workspaceId: n.workspaceId,
    event: n.event,
    brandId: n.brandId ?? null,
    contentId: n.contentId ?? null,
    targetId: n.targetId ?? null,
    dataJson: JSON.stringify(n.data),
    createdAt: n.now,
  })
}

export type LogSource = typeof systemLogs.$inferInsert['source']
export type LogLevel = typeof systemLogs.$inferInsert['level']

export interface LogInput {
  workspaceId: string
  source: LogSource
  level: LogLevel
  code: string
  data?: Record<string, unknown>
  refType?: typeof systemLogs.$inferInsert['refType']
  refId?: string | null
  now: number
}

export function insertLog(db: Db, l: LogInput) {
  return db.insert(systemLogs).values({
    id: ulid(l.now),
    workspaceId: l.workspaceId,
    source: l.source,
    level: l.level,
    code: l.code,
    dataJson: l.data ? JSON.stringify(l.data) : null,
    refType: l.refType ?? null,
    refId: l.refId ?? null,
    createdAt: l.now,
  })
}

// Short content title for notifications: the title, or the first line of the text.
export function contentLabel(content: { title: string | null, text: string | null, caption: string | null }): string | null {
  const raw = content.title ?? content.text ?? content.caption
  if (!raw) return null
  const line = raw.split('\n')[0]!.trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

// Audit trail for stored files, shown in Riwayat sistem. Every file that lands in storage and every file removed from
// it gets a line with its size and why, so "my storage is full but I have no videos" can be answered from the log.
export type FileReason = 'removed' | 'left_page' | 'unfinished' | 'unused' | 'invalid' | 'retention' | 'purge' | 'manual'
export function logFile(db: Db, f: { workspaceId: string, uploaded: boolean, source: LogSource, filename: string | null, size: number, kind?: string, reason?: FileReason, uploadId?: string | null, contentId?: string | null, now: number }) {
  return insertLog(db, {
    workspaceId: f.workspaceId,
    source: f.source,
    level: 'info',
    code: f.uploaded ? 'file_uploaded' : 'file_deleted',
    data: { filename: f.filename, size: f.size, ...(f.kind ? { kind: f.kind } : {}), ...(f.reason ? { reason: f.reason } : {}) },
    refType: f.contentId ? 'content' : f.uploadId ? 'upload' : undefined,
    refId: f.contentId ?? f.uploadId ?? null,
    now: f.now,
  })
}
