// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Target state machine as a pure function.
// Every status change on the server goes through it, so an illegal transition is never stored.
export type TargetStatus = 'draft' | 'scheduled' | 'blocked_unverified' | 'publishing' | 'published' | 'failed' | 'awaiting_manual' | 'expired' | 'cancelled'

export type TargetAction
  = | 'schedule' // draft scheduled
    | 'cancel' // cancelled by the user
    | 'block' // owner's email not verified at send time
    | 'unblock' // after verification
    | 'start' // worker starts sending
    | 'succeed' // platform accepted and published
    | 'fail' // permanent failure or out of attempts
    | 'await_manual' // TikTok inbox, waiting for the owner to tap Post
    | 'confirm_manual' // owner marked it as posted
    | 'expire' // 24 hours passed without being marked
    | 'retry' // manual retry from the dashboard

const TRANSITIONS: Record<TargetStatus, Partial<Record<TargetAction, TargetStatus>>> = {
  draft: { schedule: 'scheduled', cancel: 'cancelled' },
  scheduled: { cancel: 'cancelled', block: 'blocked_unverified', start: 'publishing' },
  blocked_unverified: { unblock: 'scheduled', cancel: 'cancelled' },
  publishing: { succeed: 'published', fail: 'failed', await_manual: 'awaiting_manual' },
  awaiting_manual: { confirm_manual: 'published', expire: 'expired' },
  failed: { retry: 'scheduled' },
  expired: { retry: 'scheduled' },
  published: {},
  cancelled: {},
}

export function nextStatus(from: TargetStatus, action: TargetAction): TargetStatus | null {
  return TRANSITIONS[from][action] ?? null
}

// Schedule and text can change as long as the target hasn't started sending.
export function isEditable(status: TargetStatus): boolean {
  return status === 'draft' || status === 'scheduled' || status === 'blocked_unverified'
}

export function isFinal(status: TargetStatus): boolean {
  return status === 'published' || status === 'cancelled'
}

export class TransitionError extends Error {
  constructor(public from: TargetStatus, public action: TargetAction) {
    super(`Transisi ${action} tidak sah dari status ${from}`)
  }
}

export function requireNextStatus(from: TargetStatus, action: TargetAction): TargetStatus {
  const next = nextStatus(from, action)
  if (!next) throw new TransitionError(from, action)
  return next
}
