<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Segmented style. Left and right arrows switch tabs.
const model = defineModel<string>({ required: true })
const props = defineProps<{ tabs: { value: string, label: string, icon?: string }[], label: string }>()
const list = ref<HTMLElement>()

function onKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  e.preventDefault()
  const i = props.tabs.findIndex(t => t.value === model.value)
  const next = props.tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + props.tabs.length) % props.tabs.length]!
  model.value = next.value
  nextTick(() => list.value?.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus())
}
</script>

<template>
  <div
    ref="list"
    role="tablist"
    :aria-label="label"
    class="inline-flex flex-wrap gap-1 rounded-[10px] border border-line bg-bg p-1"
    @keydown="onKey"
  >
    <button
      v-for="tab in tabs"
      :key="tab.value"
      type="button"
      role="tab"
      :data-value="tab.value"
      :aria-selected="model === tab.value"
      :tabindex="model === tab.value ? 0 : -1"
      class="inline-flex min-w-[70px] flex-1 items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors"
      :class="model === tab.value ? 'bg-surface font-semibold text-accent shadow-card' : 'text-muted hover:text-fg'"
      @click="model = tab.value"
    >
      <Icon
        v-if="tab.icon"
        :name="tab.icon"
        class="size-4"
        aria-hidden="true"
      />
      {{ tab.label }}
    </button>
  </div>
</template>
