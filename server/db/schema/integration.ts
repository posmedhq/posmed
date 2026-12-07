// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 3, per-workspace integrations. The other tables in this stage (platform_credentials, oauth_states, api_keys,
// webhooks, notifications) are added along with their features.
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { users } from './identity'
import { workspaces } from './workspace'
import { brands } from './channel'

// Video and cover storage per workspace. Required on CE. Optional on cloud, a workspace without a row uses the pool.
export const storageConfigs = sqliteTable('storage_configs', {
  workspaceId: text('workspace_id').primaryKey().references(() => workspaces.id, { onDelete: 'cascade' }),
  // r2, s3, b2 and minio use the S3 driver. local is CE Docker only.
  driver: text('driver', { enum: ['r2', 's3', 'b2', 'minio', 'local'] }).notNull(),
  endpoint: text('endpoint'),
  region: text('region'),
  bucket: text('bucket'),
  pathStyle: integer('path_style', { mode: 'boolean' }).notNull().default(true),
  accessKeyEnc: text('access_key_enc'),
  secretKeyEnc: text('secret_key_enc'),
  retentionDays: integer('retention_days'),
  // untested until the write-read test ("Tes tulis-baca") runs, then ok or error with its message.
  status: text('status', { enum: ['untested', 'ok', 'error'] }).notNull().default('untested'),
  lastError: text('last_error'),
  verifiedAt: integer('verified_at'),
  updatedAt: integer('updated_at').notNull(),
})

// Platform apps owned by the CE installer (Google for YouTube, Meta for Instagram, Facebook and Threads, TikTok).
// Always empty on cloud, where every platform uses Posmed's app from env.
export const platformCredentials = sqliteTable('platform_credentials', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: ['google', 'facebook', 'instagram', 'threads', 'tiktok'] }).notNull(),
  clientId: text('client_id').notNull(),
  clientSecretEnc: text('client_secret_enc').notNull(),
  extraJson: text('extra_json'),
  // untested until the connection test ("Tes koneksi") runs, then ok or error with its message.
  status: text('status', { enum: ['untested', 'ok', 'error'] }).notNull().default('untested'),
  lastError: text('last_error'),
  verifiedAt: integer('verified_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [uniqueIndex('platform_credentials_workspace_platform').on(t.workspaceId, t.platform)])

// One-time OAuth state, valid for 10 minutes. Blocks CSRF and maps the callback back to the workspace and user.
export const oauthStates = sqliteTable('oauth_states', {
  state: text('state').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  platform: text('platform').notNull(),
  purpose: text('purpose', { enum: ['connect', 'login'] }).notNull(),
  codeVerifier: text('code_verifier'),
  redirectTo: text('redirect_to'),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
}, t => [index('oauth_states_expires').on(t.expiresAt)])

// API keys for the REST API and CLI. Only the SHA-256 hash is stored, the full key is shown once at creation.
// prefix (first 11 characters, e.g. pm_AbCd1234) identifies the key in the list. brand_id NULL means all brands.
export const apiKeys = sqliteTable('api_keys', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  keyHash: text('key_hash').notNull(),
  brandId: text('brand_id').references(() => brands.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  lastUsedAt: integer('last_used_at'),
  createdAt: integer('created_at').notNull(),
  revokedAt: integer('revoked_at'),
}, t => [uniqueIndex('api_keys_hash').on(t.keyHash), index('api_keys_workspace').on(t.workspaceId)])

// Workspace notification channels. Only Telegram for now, email will follow with kind 'email'.
// Telegram config_json is { enabled, chatId, botUsername, events: { published, failed, ... } }, bot token in
// secret_enc.
export const workspaceIntegrations = sqliteTable('workspace_integrations', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['telegram', 'email'] }).notNull(),
  configJson: text('config_json').notNull(),
  secretEnc: text('secret_enc'),
  status: text('status', { enum: ['untested', 'ok', 'error'] }).notNull().default('untested'),
  lastError: text('last_error'),
  verifiedAt: integer('verified_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [uniqueIndex('workspace_integrations_kind').on(t.workspaceId, t.kind)])

// Platform API quota usage per day per project (app client ID). YouTube resets at 00:00 Pacific time, so day holds the
// Pacific date. deferred_count counts uploads pushed back because the quota ran out, early_count uploads sent early.
// Both are evidence of need when requesting a quota increase.
export const platformQuota = sqliteTable('platform_quota', {
  day: text('day').notNull(),
  platform: text('platform', { enum: ['youtube'] }).notNull(),
  project: text('project').notNull(),
  unitsUsed: integer('units_used').notNull().default(0),
  uploads: integer('uploads').notNull().default(0),
  deferredCount: integer('deferred_count').notNull().default(0),
  earlyCount: integer('early_count').notNull().default(0),
  // Set when YouTube itself reports the quota exhausted, so other uploads that day are deferred right away.
  exhaustedAt: integer('exhausted_at'),
  updatedAt: integer('updated_at').notNull(),
}, t => [primaryKey({ columns: [t.day, t.platform, t.project] })])
