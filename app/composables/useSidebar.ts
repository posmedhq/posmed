// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Desktop sidebar, wide or collapsed to icons. One shared state for the sidebar and the hamburger in the top bar,
// stored in a cookie so the server render is already right and nothing flickers on page load.
export function useSidebar() {
  const cookie = useCookie<'collapsed' | 'open'>('posmed-sidebar', { default: () => 'open', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
  const state = useState('posmed-sidebar-collapsed', () => cookie.value === 'collapsed')
  const collapsed = computed({
    get: () => state.value,
    set: (v: boolean) => {
      state.value = v
      cookie.value = v ? 'collapsed' : 'open'
    },
  })
  return { collapsed, toggle: () => (collapsed.value = !collapsed.value) }
}
