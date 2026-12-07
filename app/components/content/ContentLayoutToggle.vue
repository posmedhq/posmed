<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// List or grid switch for video lists. One choice for the Video page and every brand page, kept in a cookie so the
// server renders the chosen view right away.
const { t } = useI18n()
const layout = useContentLayout()
</script>

<template>
  <div
    class="flex rounded-control border border-line bg-surface p-0.5"
    role="group"
    :aria-label="t('videos.layout')"
  >
    <button
      v-for="l in (['list', 'grid'] as const)"
      :key="l"
      type="button"
      class="flex size-8 items-center justify-center rounded-[6px] transition-colors"
      :class="layout === l ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg'"
      :aria-pressed="layout === l"
      :aria-label="t(`videos.layouts.${l}`)"
      :title="t(`videos.layouts.${l}`)"
      @click="layout = l"
    >
      <Icon
        :name="l === 'list' ? 'lucide:list' : 'lucide:layout-grid'"
        class="size-4"
        aria-hidden="true"
      />
    </button>
  </div>
</template>
