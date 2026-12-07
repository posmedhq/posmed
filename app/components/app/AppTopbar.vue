<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Top bar next to the sidebar. Desktop: hamburger to collapse the sidebar and the Unggah video button on the left,
// bell and profile on the right. Mobile: logo on the left since the sidebar becomes the bottom bar, which holds Unggah.
const { t } = useI18n()
const { collapsed, toggle } = useSidebar()
</script>

<template>
  <header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 md:px-6">
    <button
      type="button"
      class="hidden size-9 items-center justify-center rounded-control text-muted hover:bg-box hover:text-fg md:inline-flex"
      :aria-label="collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')"
      :aria-expanded="!collapsed"
      @click="toggle"
    >
      <Icon
        :name="collapsed ? 'lucide:panel-left-open' : 'lucide:panel-left-close'"
        class="size-5"
        aria-hidden="true"
      />
    </button>
    <NuxtLink
      to="/"
      class="rounded-control md:hidden"
    >
      <AppLogo :size="28" />
    </NuxtLink>
    <div class="hidden md:block">
      <UiButton
        to="/video/new"
        variant="primary"
        icon="lucide:upload"
        size="sm"
      >
        <!-- Just "Upload": the page takes videos and photos, the icon already says what it does. -->
        {{ t('nav.upload') }}
      </UiButton>
    </div>
    <AppNavbarActions class="ml-auto" />
  </header>
</template>
