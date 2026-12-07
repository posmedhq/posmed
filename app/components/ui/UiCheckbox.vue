<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const model = defineModel<boolean>({ default: false })
defineProps<{ label: string, disabled?: boolean }>()
</script>

<template>
  <label class="inline-flex cursor-pointer items-start gap-2.5 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-50">
    <input
      v-model="model"
      type="checkbox"
      :disabled="disabled"
      class="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line accent-(--accent) disabled:cursor-not-allowed"
    >
    <span>{{ label }}</span>
  </label>
</template>
