// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 2, workspaces and usage.
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { users } from './identity'

// Plan and quota aren't stored here, both follow the owner's account (users.plan).
export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  ownerUserId: text('owner_user_id').notNull().references(() => users.id),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  retentionDays: integer('retention_days'),
  suspendedAt: integer('suspended_at'),
  suspendReason: text('suspend_reason'),
  // Riwayat sistem entries older than this are hidden for good, as if deleted, even after an upgrade. Only moves
  // forward. The rows stay stored a year for audit.
  historyHiddenBefore: integer('history_hidden_before'),
  createdAt: integer('created_at').notNull(),
}, t => [index('workspaces_owner').on(t.ownerUserId)])

export const workspaceMembers = sqliteTable('workspace_members', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['owner', 'editor'] }).notNull(),
  invitedBy: text('invited_by').references(() => users.id),
  createdAt: integer('created_at').notNull(),
}, t => [
  primaryKey({ columns: [t.workspaceId, t.userId] }),
  index('workspace_members_user').on(t.userId),
])

export const workspaceInvites = sqliteTable('workspace_invites', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role', { enum: ['owner', 'editor'] }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: integer('expires_at').notNull(),
  acceptedAt: integer('accepted_at'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
}, t => [index('workspace_invites_workspace').on(t.workspaceId)])

// Usage of all workspaces owned by one owner, combined per billing period.
export const usageCounters = sqliteTable('usage_counters', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  // YYYY-MM-DD date at the start of the period, following users.billing_anchor_at.
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  postsUsed: integer('posts_used').notNull().default(0),
  youtubeUsedToday: integer('youtube_used_today').notNull().default(0),
  youtubeDay: text('youtube_day'),
  storageBytes: integer('storage_bytes').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.periodStart] })])
