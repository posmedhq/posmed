// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { channels, contents, targets } from '../db/schema'

export type TargetRow = typeof targets.$inferSelect
export type ContentRow = typeof contents.$inferSelect
export type ChannelRow = typeof channels.$inferSelect

export interface PublishContext {
  target: TargetRow
  content: ContentRow
  channel: ChannelRow
  // Progress from the previous step, for example the upload session URI or a container ID.
  checkpoint: Record<string, unknown> | null
  attempt: number
  now: number
  // Saves progress mid-step, for example the session URI as soon as it's created, so the next attempt resumes
  // the same session even if this step fails before finishing.
  saveCheckpoint: (checkpoint: Record<string, unknown>) => Promise<void>
}

// Riwayat sistem notes from the adapter, for example an upload deferred for quota or a cover that failed to set.
export interface StepNotice {
  level: 'info' | 'warn'
  code: string
  data?: Record<string, unknown>
}

// Result of one adapter step. Long work is split up: the adapter returns continue with a checkpoint and the
// worker picks it up on the next tick, so there's never a sleep inside a single Worker invocation.
export type StepResult
  // publishedAt is set when the platform publishes later (YouTube publishAt). Empty means now.
  // warning holds problems that don't cancel the publish, for example a cover that didn't get set.
  = | { kind: 'published', postId: string, postUrl: string | null, publishedAt?: number, warning?: { code: string, message: string }, notice?: StepNotice }
    // caption goes into the notification so it can be copied, because TikTok inbox mode only carries the video.
    | { kind: 'awaiting_manual', caption?: string | null, notice?: StepNotice }
    | { kind: 'continue', checkpoint: Record<string, unknown>, delayMs: number, notice?: StepNotice }

export interface PublishAdapter {
  step: (ctx: PublishContext) => Promise<StepResult>
}

// Normalized error. permanent means no automatic retry (invalid token, rejected video),
// otherwise it's retried after 1, 5 and 15 minutes (5xx, timeout, rate limit).
// detail holds the raw platform response (JSON error body or failure reason), logged in Riwayat sistem and shown
// in the error detail modal. Never contains a token.
export class PublishError extends Error {
  detail?: unknown
  constructor(public code: string, message: string, public permanent: boolean) {
    super(message)
  }

  withDetail(detail: unknown): this {
    this.detail = detail
    return this
  }
}
