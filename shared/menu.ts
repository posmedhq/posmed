// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// One menu item in app.config (see defaults/app/app.config.ts).
export interface MenuEntry {
  to?: string
  icon: string
  order: number
  hidden?: boolean
  // Round button in the middle of the bottom bar.
  fab?: boolean
  // Settings only: group, done vs. still "coming later", and danger color.
  group?: 'account' | 'workspace' | 'danger'
  ready?: boolean
  danger?: boolean
}
