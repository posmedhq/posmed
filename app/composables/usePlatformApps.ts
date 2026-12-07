// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Which platforms have an app set up, so pages only offer what the team can actually use. YouTube needs the
// Google app, Facebook and Instagram need the unified login config_id, TikTok and Threads only need their app.
export function usePlatformApps() {
  const { data } = useFetch<{ apps: Record<string, { configId?: string | null } | null> }>('/api/platforms', { key: 'platform-apps' })
  function ready(p: Platform): boolean {
    const apps = data.value?.apps
    if (!apps) return false
    if (p === 'youtube') return !!apps.google
    if (p === 'facebook' || p === 'instagram') return !!apps[p]?.configId
    return !!apps[p]
  }
  return { ready, loaded: computed(() => !!data.value) }
}
