<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const model = defineModel<boolean>({ default: false })
// hideLabel hides the label visually, but screen readers still read it.
defineProps<{ label: string, disabled?: boolean, hideLabel?: boolean }>()
</script>

<template>
  <label class="inline-flex cursor-pointer items-center gap-3 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-50">
    <button
      type="button"
      role="switch"
      :aria-checked="model"
      :disabled="disabled"
      class="relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed"
      :class="model ? 'bg-accent' : 'bg-line'"
      @click="model = !model"
    >
      <span
        class="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform"
        :class="model && 'translate-x-4'"
      />
    </button>
    <span :class="hideLabel && 'sr-only'">{{ label }}</span>
  </label>
</template>
