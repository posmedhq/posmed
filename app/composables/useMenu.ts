// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { MenuEntry } from '../../shared/menu'

export type MenuName = 'main' | 'bottom' | 'more' | 'account' | 'profile' | 'settings'
export type MenuItem = MenuEntry & { key: string }

// Menu from app.config, sorted, without the items other layers hide.
export function useMenu(name: MenuName) {
  const config = useAppConfig()
  return computed<MenuItem[]>(() => {
    const entries = (config.posmed.menu[name] ?? {}) as Record<string, MenuEntry>
    return Object.entries(entries)
      .filter(([, item]) => !item.hidden)
      .map(([key, item]) => ({ key, ...item }))
      .sort((a, b) => a.order - b.order)
  })
}
