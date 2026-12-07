<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Sample content for the menu preview, so you can judge the menu's proportions against content. Only for /dev/menu.
const { t } = useI18n()
</script>

<template>
  <div class="flex flex-col gap-5">
    <h1>{{ t('nav.home') }}</h1>
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <UiCard
        v-for="n in 4"
        :key="n"
      >
        <UiSkeleton class="mb-3 h-3 w-24" />
        <UiSkeleton class="h-7 w-16" />
      </UiCard>
    </div>
    <UiCard>
      <UiSkeleton class="mb-4 h-4 w-40" />
      <div class="flex flex-col gap-3">
        <UiSkeleton
          v-for="n in 6"
          :key="n"
          class="h-10 w-full"
        />
      </div>
    </UiCard>
  </div>
</template>
