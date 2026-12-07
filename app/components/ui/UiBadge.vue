<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' }>(), { tone: 'neutral' })
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
    :class="{
      neutral: 'bg-box text-muted',
      accent: 'bg-accent-soft text-accent',
      ok: 'bg-ok-bg text-ok',
      warn: 'bg-warn-bg text-warn',
      bad: 'bg-bad-bg text-bad',
    }[tone]"
  >
    <slot />
  </span>
</template>
