// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 4, social accounts and brands.
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { users } from './identity'
import { workspaces } from './workspace'

// One row per connected social account. Core only enforces uniqueness per workspace, a cloud migration adds
// uniqueness across workspaces.
export const channels = sqliteTable('channels', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: ['youtube', 'instagram', 'tiktok', 'facebook', 'threads'] }).notNull(),
  // Platform-side ID, for example the YouTube channelId.
  externalId: text('external_id').notNull(),
  handle: text('handle'),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  status: text('status', { enum: ['active', 'reauth_required', 'disconnected'] }).notNull().default('active'),
  connectedBy: text('connected_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  uniqueIndex('channels_workspace_platform_external').on(t.workspaceId, t.platform, t.externalId),
  index('channels_workspace').on(t.workspaceId),
])

// Tokens live apart from channels so they're never read along with display data. All tokens are encrypted.
export const channelTokens = sqliteTable('channel_tokens', {
  channelId: text('channel_id').primaryKey().references(() => channels.id, { onDelete: 'cascade' }),
  accessTokenEnc: text('access_token_enc').notNull(),
  refreshTokenEnc: text('refresh_token_enc'),
  expiresAt: integer('expires_at'),
  scopes: text('scopes'),
  // client_id of the app that issued the token, because a refresh token can only be refreshed with the same client.
  clientId: text('client_id'),
  extraJson: text('extra_json'),
  refreshedAt: integer('refreshed_at'),
  revokedAt: integer('revoked_at'),
  lastError: text('last_error'),
})

// A brand groups social accounts that post the same content and stores default posting times per account.
// slug is the "ID untuk API" used when sending a video through the API or CLI, unique per workspace.
export const brands = sqliteTable('brands', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  // Brand logo, row ID in the images table.
  logoPath: text('logo_path'),
  // Time zone for this brand's default times and publish date (publish_date).
  timezone: text('timezone').notNull(),
  // Set when the brand is paused. Its posts are held until it resumes.
  pausedAt: integer('paused_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [uniqueIndex('brands_workspace_slug').on(t.workspaceId, t.slug)])

// Many to many: one account can be in several brands with different default times.
export const brandChannels = sqliteTable('brand_channels', {
  brandId: text('brand_id').notNull().references(() => brands.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').notNull().references(() => channels.id, { onDelete: 'cascade' }),
  // Default posting time HH:MM in the brand's time zone. Changes only apply to new posts.
  defaultTime: text('default_time').notNull(),
  position: integer('position').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, t => [primaryKey({ columns: [t.brandId, t.channelId] }), index('brand_channels_channel').on(t.channelId)])
