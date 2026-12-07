// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 5, content and scheduling.
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { users } from './identity'
import { workspaces } from './workspace'
import { brands, channels } from './channel'

// Video files uploaded straight to the workspace storage. One row per file, created when upload permission is
// requested and completed once /complete confirms the file exists and reads its MP4 header.
export const uploads = sqliteTable('uploads', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull().references(() => users.id),
  // Storage at upload time (r2, s3, b2, minio, local), so the file stays readable even if the settings change.
  storageDriver: text('storage_driver').notNull(),
  key: text('key').notNull(),
  filename: text('filename').notNull(),
  contentType: text('content_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  mode: text('mode', { enum: ['single', 'multipart', 'local'] }).notNull(),
  multipartId: text('multipart_id'),
  partSize: integer('part_size'),
  // pending until /complete, then ready if the MP4 parses, invalid if not.
  status: text('status', { enum: ['pending', 'ready', 'invalid'] }).notNull().default('pending'),
  infoJson: text('info_json'),
  checksJson: text('checks_json'),
  errorCode: text('error_code'),
  createdAt: integer('created_at').notNull(),
  completedAt: integer('completed_at'),
  // Uploads not finished by this time get cleaned up by cron.
  expiresAt: integer('expires_at').notNull(),
}, t => [
  index('uploads_workspace').on(t.workspaceId, t.createdAt),
  index('uploads_status_expires').on(t.status, t.expiresAt),
])

export const TARGET_STATUSES = ['draft', 'scheduled', 'blocked_unverified', 'publishing', 'published', 'failed', 'awaiting_manual', 'expired', 'cancelled'] as const

// One video with its base text. Scheduling lives in targets, not here, so each account can have its own time.
export const contents = sqliteTable('contents', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  // Deleting a brand doesn't delete its post history.
  brandId: text('brand_id').references(() => brands.id, { onDelete: 'set null' }),
  kind: text('kind', { enum: ['video', 'photo', 'carousel', 'story'] }).notNull().default('video'),
  title: text('title'),
  text: text('text'),
  caption: text('caption'),
  hashtags: text('hashtags'),
  // Per-platform text overrides, for example { youtube: { title, description }, instagram: { caption } }.
  platformJson: text('platform_json'),
  mediaJson: text('media_json'),
  // Storage at upload time (driver), so the file stays readable even if the settings change.
  storageRef: text('storage_ref'),
  videoPath: text('video_path'),
  videoBytes: integer('video_bytes'),
  durationSec: real('duration_sec'),
  mime: text('mime'),
  coverPath: text('cover_path'),
  thumbPath: text('thumb_path'),
  source: text('source', { enum: ['api', 'manual'] }).notNull(),
  idempotencyKey: text('idempotency_key'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  mediaDeletedAt: integer('media_deleted_at'),
  createdAt: integer('created_at').notNull(),
}, t => [
  uniqueIndex('contents_workspace_idempotency').on(t.workspaceId, t.idempotencyKey),
  index('contents_workspace_created').on(t.workspaceId, t.createdAt),
])

// One content and account pair with its schedule and status. The platform is copied from the account so history
// stays readable after the account is disconnected (channel_id becomes NULL).
export const targets = sqliteTable('targets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  contentId: text('content_id').notNull().references(() => contents.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').references(() => channels.id, { onDelete: 'set null' }),
  platform: text('platform', { enum: ['youtube', 'instagram', 'tiktok', 'facebook', 'threads'] }).notNull(),
  format: text('format', { enum: ['short', 'reels', 'story', 'feed', 'carousel'] }).notNull(),
  // Text just for this account, {title, caption}. Overrides the per-platform text in contents.platform_json and the
  // main text.
  textJson: text('text_json'),
  // Publish time in UTC milliseconds. Displayed in the brand's time zone.
  scheduledAt: integer('scheduled_at').notNull(),
  status: text('status', { enum: TARGET_STATUSES }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastErrorCode: text('last_error_code'),
  lastError: text('last_error'),
  // Problems that don't cancel the publish, for example YouTube rejecting the cover. The video still goes live.
  warningCode: text('warning_code'),
  warning: text('warning'),
  platformPostId: text('platform_post_id'),
  platformPostUrl: text('platform_post_url'),
  statsJson: text('stats_json'),
  statsAt: integer('stats_at'),
  publishedAt: integer('published_at'),
  manualConfirmedAt: integer('manual_confirmed_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  uniqueIndex('targets_content_channel').on(t.contentId, t.channelId),
  index('targets_status_scheduled').on(t.status, t.scheduledAt),
  index('targets_workspace_scheduled').on(t.workspaceId, t.scheduledAt),
])

// One row per send attempt. The worker locks a row with UPDATE … WHERE state = 'queued', so a job is never processed
// twice. checkpoint_json holds progress for step-based adapters (session URI, offset, container ID), so the next
// step can continue on another tick instead of waiting inside one invocation.
export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(),
  targetId: text('target_id').notNull().references(() => targets.id, { onDelete: 'cascade' }),
  runAt: integer('run_at').notNull(),
  state: text('state', { enum: ['queued', 'running', 'done', 'failed', 'cancelled'] }).notNull(),
  attempt: integer('attempt').notNull(),
  lockedAt: integer('locked_at'),
  lockedBy: text('locked_by'),
  checkpointJson: text('checkpoint_json'),
  errorCode: text('error_code'),
  error: text('error'),
  finishedAt: integer('finished_at'),
  createdAt: integer('created_at').notNull(),
}, t => [
  index('jobs_state_run').on(t.state, t.runAt),
  index('jobs_target').on(t.targetId),
])

// Target change history, for the post detail page and Riwayat sistem.
export const targetEvents = sqliteTable('target_events', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull().references(() => targets.id, { onDelete: 'cascade' }),
  event: text('event', { enum: ['created', 'rescheduled', 'status_changed', 'retried', 'cancelled', 'edited'] }).notNull(),
  source: text('source', { enum: ['manual', 'drag', 'bulk_shift', 'ingest', 'retry', 'worker', 'api'] }).notNull(),
  fromJson: text('from_json'),
  toJson: text('to_json'),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull(),
}, t => [index('target_events_target').on(t.targetId, t.createdAt)])
