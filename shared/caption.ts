// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Shared by the server (platform adapters) and the browser (text edit form and content view).
// Combined caption from the main text and the hashtag field, for every platform. Hashtags already in the text are
// not added again (case-insensitive), so they don't show up twice when the user writes a hashtag in the
// caption and also in the hashtag field or the API `hashtags` field.
export const HASHTAG = /#[\p{L}\p{N}_]+/gu

export function composeCaption(text: string | null | undefined, hashtags: string | null | undefined): string {
  const body = (text ?? '').trim()
  const present = new Set((body.match(HASHTAG) ?? []).map(t => t.toLowerCase()))
  const extra: string[] = []
  // The hashtag field is split on spaces or commas. Words without # get one, same as when typed in the caption.
  for (const word of (hashtags ?? '').split(/[\s,]+/)) {
    const tag = word.startsWith('#') ? word : word ? `#${word}` : ''
    if (!/^#[\p{L}\p{N}_]+$/u.test(tag)) continue
    const key = tag.toLowerCase()
    if (present.has(key)) continue
    present.add(key)
    extra.push(tag)
  }
  return [body, extra.join(' ')].filter(Boolean).join('\n\n')
}
