// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 0, system foundation. Tables with no dependencies, filled at install time or from admin.
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const systemSettings = sqliteTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json'),
  valueEnc: text('value_enc'),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at').notNull(),
})

export const featureFlags = sqliteTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  note: text('note'),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at').notNull(),
})

// NULL means unlimited.
export const planLimits = sqliteTable('plan_limits', {
  plan: text('plan', { enum: ['free', 'creator', 'team', 'ce'] }).primaryKey(),
  postsPerMonth: integer('posts_per_month'),
  postsPerDay: integer('posts_per_day'),
  youtubeDaily: integer('youtube_daily'),
  maxBrands: integer('max_brands'),
  maxChannels: integer('max_channels'),
  maxWorkspaces: integer('max_workspaces'),
  maxMembers: integer('max_members'),
  maxVideoMb: integer('max_video_mb'),
  storageMb: integer('storage_mb'),
  retentionDays: integer('retention_days'),
  historyDays: integer('history_days'),
  apiEnabled: integer('api_enabled', { mode: 'boolean' }).notNull().default(true),
  webhookEnabled: integer('webhook_enabled', { mode: 'boolean' }).notNull().default(true),
  status: text('status', { enum: ['available', 'waitlist', 'closed'] }).notNull().default('available'),
  scheduleHorizonDays: integer('schedule_horizon_days'),
  priceMonth: integer('price_month'),
  priceYear: integer('price_year'),
  updatedAt: integer('updated_at').notNull(),
})

// Rate limit counter per key, for example `login:ip:1.2.3.4` or `login:email:a@b.c`.
// Fixed window: the count goes back to 1 once reset_at passes. Old rows will be cleaned up by a daily job later.
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: integer('reset_at').notNull(),
})

// Announcements from the instance admin (the cloud console), kept as a history. The app shows the newest one that
// has started and hasn't ended or been stopped, see activeAnnouncement in server/utils/system-settings.ts.
export const announcements = sqliteTable('announcements', {
  id: text('id').primaryKey(),
  textId: text('text_id').notNull(),
  textEn: text('text_en').notNull(),
  tone: text('tone', { enum: ['info', 'warn'] }).notNull().default('info'),
  startsAt: integer('starts_at').notNull(),
  // NULL runs until stopped.
  endsAt: integer('ends_at'),
  stoppedAt: integer('stopped_at'),
  createdBy: text('created_by'),
  createdAt: integer('created_at').notNull(),
}, t => [index('announcements_starts').on(t.startsAt)])
