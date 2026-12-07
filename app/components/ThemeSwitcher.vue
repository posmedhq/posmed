<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// One button that flips between Terang and Gelap. Until it's pressed the theme follows the system, and the icon shows
// whichever theme is on. Pressing it stores the choice and stops following the system.
const colorMode = useColorMode()
const { t } = useI18n()

// colorMode.value is the theme actually applied. On the server it's unknown while following the system.
const current = computed<'light' | 'dark'>(() => (colorMode.value === 'dark' ? 'dark' : 'light'))
const next = computed(() => (current.value === 'dark' ? 'light' : 'dark'))
const label = computed(() => t('theme.switchTo', { theme: t(`theme.${next.value}`) }))
</script>

<template>
  <button
    type="button"
    class="inline-flex size-8 items-center justify-center rounded-control text-muted hover:bg-box hover:text-fg"
    :aria-label="label"
    :title="label"
    @click="colorMode.preference = next"
  >
    <!-- Rendered in the browser only: the server can't know the system theme, and a server-rendered sun would stay
         after hydration on a dark system. -->
    <ClientOnly>
      <Icon
        :name="current === 'dark' ? 'lucide:moon' : 'lucide:sun'"
        class="size-4"
        aria-hidden="true"
      />
      <template #fallback>
        <span
          class="size-4"
          aria-hidden="true"
        />
      </template>
    </ClientOnly>
  </button>
</template>
