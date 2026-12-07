<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
withDefaults(defineProps<{ title?: string, padded?: boolean }>(), { padded: true })
</script>

<template>
  <section
    class="rounded-card border border-line bg-surface shadow-card"
    :class="padded && 'p-5'"
  >
    <header
      v-if="title || $slots.actions"
      class="mb-3 flex items-center justify-between gap-3"
    >
      <h2 v-if="title">
        {{ title }}
      </h2>
      <div class="flex items-center gap-2">
        <slot name="actions" />
      </div>
    </header>
    <slot />
  </section>
</template>
