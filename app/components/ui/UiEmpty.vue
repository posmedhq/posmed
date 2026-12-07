<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import type { IllustrationName } from './UiIllustration.vue'
// illustration shows a larger flat image, for main pages that are still empty. icon is for smaller spots,
// e.g. a section inside a card.
withDefaults(defineProps<{ title: string, description?: string, icon?: string, illustration?: IllustrationName }>(), { icon: 'lucide:clapperboard' })
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
    <UiIllustration
      v-if="illustration"
      :name="illustration"
      class="mb-2"
    />
    <span
      v-else
      class="mb-1 inline-flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent"
    >
      <Icon
        :name="icon"
        class="size-6"
        aria-hidden="true"
      />
    </span>
    <p class="text-base font-bold">
      {{ title }}
    </p>
    <p
      v-if="description"
      class="max-w-md text-[13px] text-muted"
    >
      {{ description }}
    </p>
    <div
      v-if="$slots.default"
      class="mt-2"
    >
      <slot />
    </div>
  </div>
</template>
