// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { composeCaption, HASHTAG } from '../../shared/caption'

export { composeCaption }

// Most used hashtags, for suggestions when typing # in a caption. Sorted by frequency, then by most
// recently used. The displayed spelling follows the latest use.
export function topHashtags(texts: (string | null | undefined)[], limit = 50): string[] {
  const stats = new Map<string, { tag: string, count: number, order: number }>()
  texts.forEach((text, order) => {
    for (const tag of (text ?? '').match(HASHTAG) ?? []) {
      const key = tag.toLowerCase()
      const s = stats.get(key)
      if (s) s.count++
      else stats.set(key, { tag, count: 1, order })
    }
  })
  return [...stats.values()].sort((a, b) => b.count - a.count || a.order - b.order).slice(0, limit).map(s => s.tag)
}
