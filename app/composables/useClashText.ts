// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Warning text for schedule clashes on one account (see server/publishing/clashes.ts). Used by the composer, the
// calendar, and the reschedule form.
export interface ClashInfo {
  channelId: string
  at: number
  others: { targetId: string, contentId: string, title: string | null, brand: string | null, scheduledAt: number }[]
  suggestion: number
}

export function useClashText() {
  const { t } = useI18n()
  // Short version for a single account row. Names the nearest post and its brand when there is one.
  function short(c: ClashInfo, tz: string) {
    const o = c.others[0]!
    const name = o.title || t('videos.untitled')
    const time = zonedParts(o.scheduledAt, tz).time
    return o.brand ? t('clash.shortBrand', { title: name, brand: o.brand, time }) : t('clash.short', { title: name, time })
  }
  // For the toast after rescheduling, with a suggested free time.
  function long(c: ClashInfo, tz: string) {
    return t('clash.long', { text: short(c, tz), time: zonedParts(c.suggestion, tz).time })
  }
  return { short, long }
}
