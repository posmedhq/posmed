// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 1, identity and sessions.
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { planLimits } from './system'

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  // The app always stores this lowercased.
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  // User's preferred UI language, shared across devices. NULL means follow the browser.
  locale: text('locale', { enum: ['id', 'en'] }),
  // NULL for SSO-only accounts.
  passwordHash: text('password_hash'),
  plan: text('plan', { enum: ['free', 'creator', 'team', 'ce'] }).notNull().references(() => planLimits.plan),
  billingAnchorAt: integer('billing_anchor_at').notNull(),
  emailVerifiedAt: integer('email_verified_at'),
  suspendedAt: integer('suspended_at'),
  suspendReason: text('suspend_reason'),
  lastLoginAt: integer('last_login_at'),
  // Profile photo, row ID in the images table.
  avatarImageId: text('avatar_image_id'),
  createdAt: integer('created_at').notNull(),
})

// The default user avatar is public/avatar-default.svg, a white silhouette on Posmed teal.
// Small images like profile photos and brand logos, already shrunk in the browser to 256×256 WebP (about 10 to
// 30 KB). Stored in the database rather than a bucket, so they work before storage is configured and behave the same
// on Docker and Workers. IDs are random and unguessable, because images are served without login via /api/images/{id}.
export const images = sqliteTable('images', {
  id: text('id').primaryKey(),
  mime: text('mime').notNull(),
  // File content as base64, so it's the same on libSQL and D1.
  data: text('data').notNull(),
  bytes: integer('bytes').notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull(),
})

export const userIdentities = sqliteTable('user_identities', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider', { enum: ['google', 'github'] }).notNull(),
  providerUserId: text('provider_user_id').notNull(),
  email: text('email'),
  createdAt: integer('created_at').notNull(),
}, t => [
  uniqueIndex('user_identities_provider_user').on(t.provider, t.providerUserId),
  index('user_identities_user').on(t.userId),
])

// The cookie holds a random ID, the table only stores its hash.
export const sessions = sqliteTable('sessions', {
  idHash: text('id_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['user', 'admin', 'impersonate'] }).notNull().default('user'),
  userAgent: text('user_agent'),
  ip: text('ip'),
  createdAt: integer('created_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  revokedAt: integer('revoked_at'),
}, t => [index('sessions_user_revoked').on(t.userId, t.revokedAt)])

export const emailTokens = sqliteTable('email_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose', { enum: ['verify_email', 'reset_password', 'change_email', 'impersonate'] }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  newEmail: text('new_email'),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
  createdAt: integer('created_at').notNull(),
}, t => [index('email_tokens_user').on(t.userId)])

// Magic link, phase 2.
export const loginTokens = sqliteTable('login_tokens', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  ip: text('ip'),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
  createdAt: integer('created_at').notNull(),
}, t => [index('login_tokens_email').on(t.email)])

export const userMfa = sqliteTable('user_mfa', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  totpSecretEnc: text('totp_secret_enc'),
  // Hashes of the backup codes, not the codes themselves.
  backupCodesJson: text('backup_codes_json'),
  enabledAt: integer('enabled_at'),
  // Last 30-second step used, so the same TOTP code can't be used twice.
  lastTotpStep: integer('last_totp_step'),
})

export const passkeys = sqliteTable('passkeys', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  credentialId: text('credential_id').notNull().unique(),
  publicKey: text('public_key').notNull(),
  signCount: integer('sign_count').notNull().default(0),
  name: text('name'),
  createdAt: integer('created_at').notNull(),
  lastUsedAt: integer('last_used_at'),
}, t => [index('passkeys_user').on(t.userId)])
