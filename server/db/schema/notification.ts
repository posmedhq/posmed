// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 6, notifications and logs. Text isn't stored. We store the event kind and its data (data_json) and build the
// text when it's shown or sent, so it follows the reader's language.
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { users } from './identity'
import { workspaces } from './workspace'
import { brands } from './channel'
import { contents, targets } from './content'

export const NOTIFICATION_EVENTS = ['published', 'failed', 'awaiting_manual', 'reauth_required', 'ingested', 'storage_full'] as const

// One row per event per workspace. Per-user read state lives in notification_reads.
export const notifications = sqliteTable('notifications', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  event: text('event', { enum: NOTIFICATION_EVENTS }).notNull(),
  brandId: text('brand_id').references(() => brands.id, { onDelete: 'set null' }),
  contentId: text('content_id').references(() => contents.id, { onDelete: 'set null' }),
  targetId: text('target_id').references(() => targets.id, { onDelete: 'set null' }),
  // Snapshot of the data at event time (title, account, platform, link, error code), readable even after the source
  // is deleted.
  dataJson: text('data_json').notNull(),
  // pending until the worker checks the Telegram settings, then sent, skipped (not enabled), or failed.
  telegramStatus: text('telegram_status', { enum: ['pending', 'sent', 'skipped', 'failed'] }).notNull().default('pending'),
  telegramAttempts: integer('telegram_attempts').notNull().default(0),
  telegramError: text('telegram_error'),
  sentTelegramAt: integer('sent_telegram_at'),
  createdAt: integer('created_at').notNull(),
}, t => [
  index('notifications_workspace_created').on(t.workspaceId, t.createdAt),
  index('notifications_telegram_status').on(t.telegramStatus, t.createdAt),
])

export const notificationReads = sqliteTable('notification_reads', {
  notificationId: text('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  readAt: integer('read_at').notNull(),
}, t => [primaryKey({ columns: [t.notificationId, t.userId] })])

// Riwayat sistem: events from the API, worker, platforms and notification delivery. Messages are built from code
// and data_json.
export const systemLogs = sqliteTable('system_logs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  source: text('source', { enum: ['api', 'worker', 'platform', 'notification', 'auth'] }).notNull(),
  level: text('level', { enum: ['info', 'warn', 'error'] }).notNull(),
  code: text('code').notNull(),
  dataJson: text('data_json'),
  // Reference for the Ref column, for example a target or content.
  refType: text('ref_type', { enum: ['target', 'content', 'notification', 'api_key', 'channel', 'upload'] }),
  refId: text('ref_id'),
  createdAt: integer('created_at').notNull(),
}, t => [
  index('system_logs_workspace_created').on(t.workspaceId, t.createdAt),
  index('system_logs_created').on(t.createdAt),
])
