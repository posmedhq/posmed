// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Layer holding the Community Edition defaults that the cloud layer may override: menus in app/app.config.ts, the
// account settings below, and components in app/components such as AuthLoginFooter.
// nuxt.config.ts lists it last in extends, so it has the lowest priority. Don't move it to layers/: Nuxt registers
// that folder automatically with a higher priority than extends.
export default defineNuxtConfig({
  runtimeConfig: {
    accounts: {
      // /setup creates the owner account while the database is empty. The cloud has no owner account, people sign
      // up instead, so the cloud layer turns this off.
      setup: true,
      // Plan given to every new account (setup, invites, and the cloud's own sign-up).
      plan: 'ce',
    },
  },
})
