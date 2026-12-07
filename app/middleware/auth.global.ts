// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Redirects based on auth state. The real check still happens on the server, this just sends the user
// straight to the right page.
//
// meta.auth: 'user' (default, must be signed in), 'guest' (only when signed out, e.g. /login), 'public' (open),
// 'none' (skip Posmed sign-in entirely, for pages with their own access control such as the cloud console behind
// Cloudflare Access; setup and session aren't checked either).
export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path.startsWith('/dev') || to.meta.auth === 'none') return
  const { state, refresh } = useAuth()
  if (!state.value) await refresh()
  const auth = state.value!

  // Language follows the account setting on every device. Before sign-in, it follows the cookie or browser.
  const i18n = useNuxtApp().$i18n
  if (auth.user?.locale && auth.user.locale !== i18n.locale.value) await i18n.setLocale(auth.user.locale)

  if (auth.setupRequired) return to.path === '/setup' ? undefined : navigateTo('/setup')
  if (to.path === '/setup') return navigateTo(auth.user ? '/' : '/login')

  const access = to.meta.auth ?? 'user'
  if (access === 'public') return
  if (access === 'guest') return auth.user ? navigateTo(safeNext(to.query.next)) : undefined
  if (!auth.user) return navigateTo({ path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } })
})
