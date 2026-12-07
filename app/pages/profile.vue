<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Profil shell, opened from the account menu: the person's own pages on the left, the selected one on the right. None
// of this belongs to a team, so it follows the user to any workspace. Below 1024 px the menu turns into a row of
// buttons above the panel, same as Pengaturan.
const { t } = useI18n()
const route = useRoute()
const menu = useMenu('profile')
const active = (to?: string) => route.path === to
</script>

<template>
  <div class="flex flex-col gap-5">
    <h1>{{ t('profilePage.title') }}</h1>
    <div class="flex flex-col items-start gap-6 lg:flex-row">
      <nav
        :aria-label="t('profilePage.navLabel')"
        class="flex w-full flex-row flex-wrap gap-1 lg:w-[220px] lg:shrink-0 lg:flex-col lg:gap-0.5"
      >
        <NuxtLink
          v-for="item in menu"
          :key="item.key"
          :to="item.to!"
          class="flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-sm font-medium transition-colors"
          :class="active(item.to)
            ? 'border-line bg-surface font-semibold text-accent shadow-[var(--shadow),inset_3px_0_0_var(--accent)]'
            : 'border-transparent text-muted hover:border-line hover:bg-surface hover:text-fg'"
          :aria-current="active(item.to) ? 'page' : undefined"
        >
          <Icon
            :name="item.icon"
            class="size-[18px] shrink-0"
            aria-hidden="true"
          />
          {{ t(`profilePage.nav.${item.key}`) }}
        </NuxtLink>
      </nav>
      <div class="w-full min-w-0 flex-1">
        <NuxtPage />
      </div>
    </div>
  </div>
</template>
