<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// sm sits inside buttons next to the label, the default is for loading areas.
const props = defineProps<{ size?: 'sm' | 'md' }>()
const { t } = useI18n()
</script>

<template>
  <!-- shrink-0 keeps the ring round inside tight flex rows, it used to get squeezed into an oval. -->
  <span
    role="status"
    :class="['inline-block shrink-0 animate-spin rounded-full border-current border-r-transparent', props.size === 'sm' ? 'size-3.5 border-[1.5px]' : 'size-5 border-2']"
  >
    <span class="sr-only">{{ t('common.loading') }}</span>
  </span>
</template>
