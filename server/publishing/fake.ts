// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { PublishError, type PublishAdapter } from './types'

// Fake adapter to prove out the scheduling engine before using real platforms.
// Enabled with POSMED_FAKE_PUBLISH=1. Behavior is driven by the content text:
//   #gagal            permanent rejection, no retry
//   #gagalsementara   transient failure twice, succeeds on the third attempt
//   #lambat           takes three steps (continues twice on later ticks), then publishes
export const fakeAdapter: PublishAdapter = {
  async step({ target, content, checkpoint, attempt }) {
    const text = `${content.title ?? ''} ${content.text ?? ''} ${content.caption ?? ''} ${content.hashtags ?? ''}`.toLowerCase()
    if (/#gagal(?!sementara)\b/.test(text)) throw new PublishError('fake_rejected', 'Ditolak adapter tiruan (#gagal).', true)
    if (text.includes('#gagalsementara') && attempt <= 2) throw new PublishError('fake_unavailable', `Gagal sementara adapter tiruan, percobaan ${attempt}.`, false)
    const step = Number(checkpoint?.step ?? 0)
    if (text.includes('#lambat') && step < 2) return { kind: 'continue', checkpoint: { step: step + 1 }, delayMs: 60_000 }
    return { kind: 'published', postId: `fake-${target.id}`, postUrl: `https://posmed.invalid/${target.platform}/${target.id}` }
  },
}
