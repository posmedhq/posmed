<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Desktop navbar. On mobile the menu is hidden and AppBottomBar takes over.
const props = withDefaults(defineProps<{ sticky?: boolean, activePath?: string }>(), { sticky: true })
const { t } = useI18n()
const { isActive } = useNavActive(() => props.activePath)
const mainMenu = useMenu('main')
</script>

<template>
  <header
    class="z-20 border-b border-line bg-surface"
    :class="sticky && 'sticky top-0'"
  >
    <div class="mx-auto flex min-h-14 w-full max-w-[1400px] items-center gap-4 px-4 md:px-8">
      <NuxtLink
        to="/"
        class="rounded-control"
      >
        <AppLogo :size="28" />
      </NuxtLink>
      <nav
        :aria-label="t('nav.main')"
        class="ml-4 hidden items-center gap-1 md:flex"
      >
        <NuxtLink
          v-for="item in mainMenu"
          :key="item.key"
          :to="item.to!"
          class="rounded-control px-3 py-2 text-sm font-medium transition-colors"
          :class="isActive(item.to!) ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg'"
          :aria-current="isActive(item.to!) ? 'page' : undefined"
        >
          {{ t(`nav.${item.key}`) }}
        </NuxtLink>
      </nav>
      <AppNavbarActions class="ml-auto" />
    </div>
  </header>
</template>
