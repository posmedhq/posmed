// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Notification summary for the bell: the latest few and the unread count, shared by all components.
export function useNotifications() {
  const state = useState('posmed-notifications', () => ({ items: [] as NotificationItem[], unread: 0, loaded: false }))

  async function refresh() {
    try {
      const res = await $fetch<{ items: NotificationItem[], unread: number }>('/api/notifications', { query: { limit: 6 } })
      state.value = { items: res.items, unread: res.unread, loaded: true }
    }
    catch {
      // The bell must never break the page. Try again on the next round.
    }
  }

  // No ids means all of them.
  async function markRead(ids?: string[]) {
    if (ids && !ids.length) return
    await $fetch('/api/notifications/read', { method: 'POST', body: ids ? { ids } : { all: true } })
    await refresh()
  }

  return { state, refresh, markRead }
}
