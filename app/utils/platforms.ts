// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Icons from the Simple Icons collection, for chips. Login buttons and official materials still use each platform's
// own assets.
export const PLATFORMS = {
  youtube: { icon: 'simple-icons:youtube', text: 'text-yt', bg: 'bg-yt-bg' },
  instagram: { icon: 'simple-icons:instagram', text: 'text-ig', bg: 'bg-ig-bg' },
  tiktok: { icon: 'simple-icons:tiktok', text: 'text-tt', bg: 'bg-tt-bg' },
  facebook: { icon: 'simple-icons:facebook', text: 'text-fb', bg: 'bg-fb-bg' },
  threads: { icon: 'simple-icons:threads', text: 'text-th', bg: 'bg-th-bg' },
} as const

export type Platform = keyof typeof PLATFORMS

export const STATUS_TONE = {
  draft: 'neutral',
  scheduled: 'neutral',
  publishing: 'accent',
  published: 'ok',
  failed: 'bad',
  awaiting_manual: 'warn',
  expired: 'bad',
  cancelled: 'neutral',
  blocked_unverified: 'warn',
} as const

export type TargetStatus = keyof typeof STATUS_TONE
