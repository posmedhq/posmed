<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const props = defineProps<{ platform: Platform, label?: string, compact?: boolean }>()
const { t } = useI18n()
const p = computed(() => PLATFORMS[props.platform])
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full text-[13px] font-medium"
    :class="[p.bg, p.text, compact ? 'size-[22px] shrink-0 justify-center' : 'py-1 pr-2.5 pl-1.5']"
    :title="compact ? (label ?? t(`platform.${platform}`)) : undefined"
  >
    <Icon
      :name="p.icon"
      class="size-3.5"
      aria-hidden="true"
    />
    <span :class="compact && 'sr-only'">{{ label ?? t(`platform.${platform}`) }}</span>
  </span>
</template>
