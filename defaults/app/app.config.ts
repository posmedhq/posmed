// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Posmed menu definitions. These are the Community Edition defaults, the posmed-cloud layer overrides them through
// its own app.config. Nuxt merges every layer's app.config with defu, and the project itself always wins over its
// layers. That's why these defaults live in their own layer (defaults/), listed after the cloud layer in extends:
// if they sat in the app's own app.config, the cloud layer could never override them.
//
// Menus are objects keyed by id, not arrays, because defu concatenates arrays and can't drop items.
// The cloud layer just writes `status: { hidden: true }` to hide a menu, or adds new keys.
// `order` sets the position, so extra menus can be slotted in between.

import type { MenuEntry } from '../../shared/menu'

export default defineAppConfig({
  posmed: {
    // Multiple workspaces per account is on hold until there's a real need. Every account still has one workspace
    // as the data boundary, and members are invited into it. Turning this on shows "Buat workspace" in the account
    // menu and the Lainnya panel. The API already exists.
    features: {
      multiWorkspace: false,
    },
    // Privacy policy and terms, per UI language. CE has no legal pages of its own, so the links stay hidden until an
    // installer or edition fills these in (the cloud points them at posmed.id).
    legal: {
      privacy: { id: '', en: '' },
      terms: { id: '', en: '' },
    },
    menu: {
      // Desktop navbar.
      main: {
        home: { to: '/', icon: 'lucide:house', order: 10 },
        schedule: { to: '/schedule', icon: 'lucide:calendar-days', order: 30 },
        videos: { to: '/video', icon: 'lucide:clapperboard', order: 20 },
        accounts: { to: '/accounts', icon: 'lucide:at-sign', order: 50 },
        brands: { to: '/brand', icon: 'lucide:layers', order: 40 },
      } as Record<string, MenuEntry>,
      // Mobile bottom bar, with Lainnya at the far right.
      bottom: {
        home: { to: '/', icon: 'lucide:house', order: 10 },
        schedule: { to: '/schedule', icon: 'lucide:calendar-days', order: 40 },
        create: { to: '/video/new', icon: 'lucide:upload', order: 30, fab: true },
        videos: { to: '/video', icon: 'lucide:clapperboard', order: 20 },
      } as Record<string, MenuEntry>,
      // Lainnya panel on mobile.
      more: {
        accounts: { to: '/accounts', icon: 'lucide:at-sign', order: 20 },
        brands: { to: '/brand', icon: 'lucide:layers', order: 10 },
        notifications: { to: '/notifications', icon: 'lucide:bell', order: 30 },
        history: { to: '/history', icon: 'lucide:history', order: 40 },
        status: { to: '/status', icon: 'lucide:activity', order: 50 },
        help: { to: '/help', icon: 'lucide:life-buoy', order: 60 },
        settings: { to: '/settings', icon: 'lucide:settings', order: 55 },
      } as Record<string, MenuEntry>,
      // Account dropdown at the top right. Notifications, History, Status, and Help live in the sidebar, not here.
      account: {
        // One entry for everything personal. The Profil page holds Data diri, password, 2FA, and sessions.
        profile: { to: '/profile', icon: 'lucide:user', order: 10 },
      } as Record<string, MenuEntry>,
      // Profil, the person's own pages. They follow the user to any team.
      profile: {
        'info': { to: '/profile', icon: 'lucide:user', order: 10 },
        'password': { to: '/profile/password', icon: 'lucide:key-round', order: 20 },
        'two-factor': { to: '/profile/two-factor', icon: 'lucide:shield-check', order: 30 },
        'sessions': { to: '/profile/sessions', icon: 'lucide:monitor-smartphone', order: 40 },
      } as Record<string, MenuEntry>,
      // Pengaturan, the team's settings (the workspace is called "tim" in the UI).
      settings: {
        // Team name, time zone, and members.
        'team': { group: 'workspace', icon: 'lucide:users', order: 110, ready: true },
        // CE has no plans, so it's hidden. The cloud layer brings it back with hidden: false.
        'plan': { group: 'workspace', icon: 'lucide:layers', order: 120, hidden: true },
        'platforms': { group: 'workspace', icon: 'lucide:link-2', order: 130, ready: true },
        'storage': { group: 'workspace', icon: 'lucide:database', order: 140, ready: true },
        'notifications': { group: 'workspace', icon: 'lucide:bell', order: 150, ready: true },
        // API keys for the REST API, CLI, and MCP.
        'api': { group: 'workspace', icon: 'lucide:key-round', order: 160, ready: true },
        'webhooks': { group: 'workspace', icon: 'lucide:webhook', order: 170, ready: true },
        // Deleting the team or the account is a cloud thing (the user can't reach the server). A CE owner already
        // controls the database, so it stays hidden here and the cloud layer turns it on with hidden: false.
        'danger-zone': { group: 'danger', icon: 'lucide:triangle-alert', order: 900, danger: true, hidden: true },
      } as Record<string, MenuEntry>,
    },
  },
})
