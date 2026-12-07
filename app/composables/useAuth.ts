// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Shared auth state for the whole app. Filled once by the auth.global middleware, on both server and client.
export interface AuthUser {
  id: string
  email: string
  name: string
  plan: string
  locale: 'id' | 'en' | null
  avatarUrl: string | null
  emailVerified: boolean
  // Signed in by an instance admin from the cloud console, to help with a problem.
  impersonated?: boolean
}

export interface WorkspaceInfo {
  id: string
  name: string
  slug: string
  timezone: string
  role: 'owner' | 'editor'
  ownerUserId: string
}

export interface AuthState {
  setupRequired: boolean
  user: AuthUser | null
  workspace: WorkspaceInfo | null
  workspaces: WorkspaceInfo[]
  turnstileSiteKey: string | null
  emailEnabled: boolean
  scheduleHorizonDays: number | null
  sso: { google: boolean }
  announcement: { id?: string, text: { id: string, en: string }, tone: 'info' | 'warn', until: number | null } | null
}

export function useAuth() {
  const state = useState<AuthState | null>('auth', () => null)
  // On the server, forward the request cookies to /api/auth/state.
  const fetcher = useRequestFetch()

  async function refresh() {
    if (import.meta.server) {
      // During SSR, cookies refreshed by /api/auth/state (for example an invalid active team) have to be passed on to
      // the page response, otherwise the browser keeps the old cookie.
      // Use event.fetch, not the global $fetch, because only event.fetch passes event.context to internal calls.
      // Without it the D1 binding (context.cloudflare.env) is missing on Workers and SSR fails with a 500.
      const event = useRequestEvent()
      if (event) {
        // Grab this before the await because the Nuxt context can be lost after it. h3's appendResponseHeader isn't
        // available in app code, so the old and new cookies are merged through useResponseHeader.
        const setCookie = useResponseHeader('set-cookie')
        const res = await event.fetch('/api/auth/state')
        if (!res.ok) throw createError({ statusCode: res.status, statusMessage: res.statusText })
        const fresh = res.headers.getSetCookie()
        if (fresh.length) {
          const prev = setCookie.value
          setCookie.value = [...(Array.isArray(prev) ? prev : prev ? [String(prev)] : []), ...fresh]
        }
        state.value = await res.json() as AuthState
        return
      }
    }
    state.value = await fetcher<AuthState>('/api/auth/state')
  }

  // Switch workspace, then reload all page data, since it belongs to the other workspace.
  async function switchWorkspace(id: string) {
    if (id === state.value?.workspace?.id) return
    await $fetch('/api/workspaces/switch', { method: 'POST', body: { id } })
    await refresh()
    await navigateTo('/')
    await refreshNuxtData()
  }

  async function logout() {
    await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    if (state.value) state.value = { ...state.value, user: null, workspace: null, workspaces: [] }
    await navigateTo('/login')
  }

  return {
    state,
    user: computed(() => state.value?.user ?? null),
    workspace: computed(() => state.value?.workspace ?? null),
    workspaces: computed(() => state.value?.workspaces ?? []),
    // How far ahead a publish date can be, from the plan (CE defaults to 365 days).
    horizonDays: computed(() => state.value?.scheduleHorizonDays ?? 365),
    refresh,
    switchWorkspace,
    logout,
  }
}

// Where to go after sign-in. Only paths on this site, so it can't be abused to redirect to another site.
export function safeNext(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/'
}
