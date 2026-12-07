<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import { NuxtLink } from '#components'
// Desktop sidebar: logo, main menu, Lainnya group, and Pengaturan at the bottom.
// Collapses to icons via the hamburger in AppTopbar. Hidden on mobile, replaced by AppBottomBar.
const { t } = useI18n()
const { isActive } = useNavActive()
const { collapsed } = useSidebar()
const { version } = useRuntimeConfig().public
const mainMenu = useMenu('main')
// The mobile Lainnya panel also has Akun sosmed, Brand, and Pengaturan. Here the first two are already in the main
// menu and Pengaturan sits at the bottom, so they're not repeated.
// Pengaturan is in the Lainnya group, right above Bantuan & API (order comes from app.config).
// The version links to Status sistem, unless the edition hides that page (the cloud does).
const statusShown = computed(() => !useAppConfig().posmed.menu.more.status?.hidden)
const moreMenu = computed(() => useMenu('more').value.filter(i => !['accounts', 'brands'].includes(i.key)))

const linkClass = (to: string) => [
  'flex items-center rounded-control font-medium transition-colors',
  collapsed.value ? 'size-10 justify-center' : 'w-full gap-3 px-3 py-2 text-sm',
  isActive(to) ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg',
]
</script>

<template>
  <aside
    class="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface pb-3 transition-[width] duration-200 md:flex"
    :class="collapsed ? 'w-[72px] items-center px-2' : 'w-60 px-3'"
  >
    <!-- Logo as tall as the topbar but without a border, left aligned with the menu items, so it sits in the sidebar
         like the first item instead of in a box of its own. -->
    <NuxtLink
      to="/"
      class="mb-3 flex h-14 shrink-0 items-center self-stretch rounded-control"
      :class="collapsed ? 'justify-center' : 'px-2.5'"
    >
      <AppLogo
        :size="28"
        :with-name="!collapsed"
      />
    </NuxtLink>
    <nav
      class="flex w-full flex-1 flex-col gap-0.5 overflow-y-auto"
      :class="collapsed && 'items-center'"
      :aria-label="t('nav.main')"
    >
      <p
        v-if="!collapsed"
        class="mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase"
      >
        {{ t('nav.menu') }}
      </p>
      <NuxtLink
        v-for="item in mainMenu"
        :key="item.key"
        :to="item.to!"
        :class="linkClass(item.to!)"
        :title="collapsed ? t(`nav.${item.key}`) : undefined"
        :aria-current="isActive(item.to!) ? 'page' : undefined"
      >
        <Icon
          :name="item.icon"
          class="size-[18px] shrink-0"
          aria-hidden="true"
        />
        <span :class="collapsed && 'sr-only'">{{ t(`nav.${item.key}`) }}</span>
      </NuxtLink>
      <p
        v-if="!collapsed"
        class="mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase"
      >
        {{ t('nav.more') }}
      </p>
      <div
        v-else
        class="my-2 h-px w-8 bg-line"
        aria-hidden="true"
      />
      <NuxtLink
        v-for="item in moreMenu"
        :key="item.key"
        :to="item.to!"
        :class="linkClass(item.to!)"
        :title="collapsed ? t(`nav.${item.key}`) : undefined"
        :aria-current="isActive(item.to!) ? 'page' : undefined"
      >
        <Icon
          :name="item.icon"
          class="size-[18px] shrink-0"
          aria-hidden="true"
        />
        <span :class="collapsed && 'sr-only'">{{ t(`nav.${item.key}`) }}</span>
      </NuxtLink>
    </nav>
    <!-- App version, bumped one minor per passed phase gate. Hidden when the sidebar is collapsed. -->
    <component
      :is="statusShown ? NuxtLink : 'span'"
      v-if="!collapsed"
      :to="statusShown ? '/status' : undefined"
      class="tech mt-2 self-center px-3 text-center text-[11px] text-muted"
      :class="statusShown && 'hover:text-fg'"
    >
      v{{ version }}
    </component>
  </aside>
</template>
