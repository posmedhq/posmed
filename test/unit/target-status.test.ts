// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { isEditable, nextStatus, requireNextStatus, TransitionError, type TargetAction, type TargetStatus } from '../../server/publishing/status'

const STATUSES: TargetStatus[] = ['draft', 'scheduled', 'blocked_unverified', 'publishing', 'published', 'failed', 'awaiting_manual', 'expired', 'cancelled']
const ACTIONS: TargetAction[] = ['schedule', 'cancel', 'block', 'unblock', 'start', 'succeed', 'fail', 'await_manual', 'confirm_manual', 'expire', 'retry']

// Every valid transition. Any other pair must be rejected.
const ALLOWED: [TargetStatus, TargetAction, TargetStatus][] = [
  ['draft', 'schedule', 'scheduled'],
  ['draft', 'cancel', 'cancelled'],
  ['scheduled', 'cancel', 'cancelled'],
  ['scheduled', 'block', 'blocked_unverified'],
  ['scheduled', 'start', 'publishing'],
  ['blocked_unverified', 'unblock', 'scheduled'],
  ['blocked_unverified', 'cancel', 'cancelled'],
  ['publishing', 'succeed', 'published'],
  ['publishing', 'fail', 'failed'],
  ['publishing', 'await_manual', 'awaiting_manual'],
  ['awaiting_manual', 'confirm_manual', 'published'],
  ['awaiting_manual', 'expire', 'expired'],
  ['failed', 'retry', 'scheduled'],
  ['expired', 'retry', 'scheduled'],
]

describe('mesin status target', () => {
  it.each(ALLOWED)('%s + %s → %s', (from, action, to) => {
    expect(nextStatus(from, action)).toBe(to)
  })

  it('semua pasangan di luar daftar ditolak', () => {
    for (const from of STATUSES) {
      for (const action of ACTIONS) {
        if (ALLOWED.some(([f, a]) => f === from && a === action)) continue
        expect(nextStatus(from, action), `${from} + ${action}`).toBeNull()
      }
    }
  })

  it('published dan cancelled adalah status akhir', () => {
    for (const action of ACTIONS) {
      expect(nextStatus('published', action)).toBeNull()
      expect(nextStatus('cancelled', action)).toBeNull()
    }
  })

  it('pembatalan hanya dari draft, scheduled, atau tertahan verifikasi', () => {
    expect(STATUSES.filter(s => nextStatus(s, 'cancel'))).toEqual(['draft', 'scheduled', 'blocked_unverified'])
  })

  it('jadwal hanya bisa diubah sebelum mulai dikirim', () => {
    expect(STATUSES.filter(isEditable)).toEqual(['draft', 'scheduled', 'blocked_unverified'])
  })

  it('transisi tidak sah melempar TransitionError', () => {
    expect(() => requireNextStatus('published', 'cancel')).toThrow(TransitionError)
    expect(requireNextStatus('scheduled', 'start')).toBe('publishing')
  })
})
