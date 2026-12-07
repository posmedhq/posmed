// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Outgoing webhooks and calendar feeds (Phase 7). Both are ways back from Posmed into the user's systems or apps.
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { users } from './identity'
import { workspaces } from './workspace'
import { brands } from './channel'
import { notifications } from './notification'

export const WEBHOOK_EVENTS = ['target.published', 'target.failed', 'target.awaiting_manual'] as const

// Webhook receiver URLs per workspace. The secret signs deliveries (HMAC SHA-256). It's stored encrypted because we
// need to read it again to sign, and it's only shown once at creation.
export const webhooks = sqliteTable('webhooks', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  secretEnc: text('secret_enc').notNull(),
  // Events to send, values from WEBHOOK_EVENTS.
  eventsJson: text('events_json').notNull(),
  status: text('status', { enum: ['active', 'disabled'] }).notNull().default('active'),
  // Result of the last delivery: HTTP status, or an error code such as timeout.
  lastStatus: text('last_status'),
  lastSentAt: integer('last_sent_at'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [index('webhooks_workspace').on(t.workspaceId)])

// One delivery to one webhook. The id stays the same across retries and is included in the payload, so the receiver
// can drop duplicates. Notification deliveries are unique per webhook, test deliveries (ping) have no notification.
export const webhookDeliveries = sqliteTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  webhookId: text('webhook_id').notNull().references(() => webhooks.id, { onDelete: 'cascade' }),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  notificationId: text('notification_id').references(() => notifications.id, { onDelete: 'set null' }),
  event: text('event').notNull(),
  payloadJson: text('payload_json').notNull(),
  status: text('status', { enum: ['pending', 'sent', 'failed'] }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at').notNull(),
  responseStatus: integer('response_status'),
  error: text('error'),
  createdAt: integer('created_at').notNull(),
  sentAt: integer('sent_at'),
}, t => [
  uniqueIndex('webhook_deliveries_notification').on(t.webhookId, t.notificationId),
  index('webhook_deliveries_due').on(t.status, t.nextAttemptAt),
  index('webhook_deliveries_webhook_created').on(t.webhookId, t.createdAt),
])

// Read-only iCal feed for Google Calendar, phone calendars and so on. The token is separate from API keys, stored
// as a hash, and can be revoked. Empty brand_id means all brands.
export const calendarFeeds = sqliteTable('calendar_feeds', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  brandId: text('brand_id').references(() => brands.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  name: text('name').notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  lastFetchedAt: integer('last_fetched_at'),
  createdAt: integer('created_at').notNull(),
  revokedAt: integer('revoked_at'),
}, t => [uniqueIndex('calendar_feeds_token').on(t.tokenHash), index('calendar_feeds_workspace').on(t.workspaceId)])
