<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Attributes like id, disabled, and aria-describedby go to the select, not the wrapper.
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
defineProps<{
  options: { value: string, label: string, disabled?: boolean }[]
  invalid?: boolean
  // Empty option text that can't be reselected, for fields that don't have a value yet.
  placeholder?: string
  // sm matches the small time inputs, for selects inside a row of compact controls.
  size?: 'sm' | 'md'
}>()
</script>

<template>
  <div class="relative">
    <select
      v-bind="$attrs"
      v-model="model"
      :class="[controlClass(invalid), size === 'sm' ? 'h-8 pr-8 text-[13px]' : 'h-10 pr-9', 'appearance-none', placeholder && !model ? 'text-muted' : '']"
      :aria-invalid="invalid || undefined"
    >
      <option
        v-if="placeholder"
        value=""
        disabled
      >
        {{ placeholder }}
      </option>
      <option
        v-for="o in options"
        :key="o.value"
        :value="o.value"
        :disabled="o.disabled"
      >
        {{ o.label }}
      </option>
    </select>
    <Icon
      name="lucide:chevron-down"
      class="pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted"
      :class="size === 'sm' ? 'right-2.5 size-3.5' : 'right-3 size-4'"
      aria-hidden="true"
    />
  </div>
</template>
