// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Works out which menu item is active. The component catalog can pass a fake path through override.
export function useNavActive(override?: () => string | undefined) {
  const route = useRoute()
  const path = computed(() => override?.() ?? route.path)
  const isActive = (to: string) => (to === '/' ? path.value === '/' : path.value.startsWith(to))
  return { path, isActive }
}
