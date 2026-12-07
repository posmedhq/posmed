<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Text input. readonly looks like a disabled field with a lock icon but stays readonly (not disabled) so the text
// can still be selected and copied. Outside classes go on the wrapper, for layout.
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
const props = defineProps<{ invalid?: boolean, readonly?: boolean, size?: 'sm' | 'md' }>()
const height = computed(() => props.size === 'sm' ? 'h-8 text-[13px]' : 'h-10')
const attrs = useAttrs()
const inputAttrs = computed(() => {
  const { class: _, ...rest } = attrs
  return rest
})
</script>

<template>
  <div
    v-if="readonly"
    class="relative min-w-0 flex-1"
    :class="attrs.class"
  >
    <Icon
      name="lucide:lock"
      class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
      aria-hidden="true"
    />
    <input
      v-bind="inputAttrs"
      v-model="model"
      readonly
      :class="[controlClass(invalid), height, 'cursor-default bg-box pl-9 text-muted hover:border-line']"
      :aria-invalid="invalid || undefined"
    >
  </div>
  <input
    v-else
    v-bind="$attrs"
    v-model="model"
    :class="[controlClass(invalid), height]"
    :aria-invalid="invalid || undefined"
  >
</template>
