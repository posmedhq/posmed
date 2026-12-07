<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const props = withDefaults(defineProps<{
  tone?: 'info' | 'warn' | 'bad' | 'ok'
  title?: string
  dismissible?: boolean
}>(), { tone: 'info' })
const emit = defineEmits<{ dismiss: [] }>()
const { t } = useI18n()

const style = computed(() => ({
  info: { box: 'border-line bg-accent-soft text-fg', icon: 'lucide:info', iconClass: 'text-accent' },
  warn: { box: 'border-warn-line bg-warn-bg text-fg', icon: 'lucide:triangle-alert', iconClass: 'text-warn' },
  bad: { box: 'border-bad bg-bad-bg text-fg', icon: 'lucide:circle-x', iconClass: 'text-bad' },
  ok: { box: 'border-ok bg-ok-bg text-fg', icon: 'lucide:circle-check', iconClass: 'text-ok' },
}[props.tone]))
</script>

<template>
  <div
    :role="tone === 'bad' ? 'alert' : 'status'"
    class="flex items-start gap-3 rounded-control border px-4 py-3 text-[13px]"
    :class="style.box"
  >
    <Icon
      :name="style.icon"
      class="mt-0.5 size-4 shrink-0"
      :class="style.iconClass"
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <p
        v-if="title"
        class="font-semibold"
      >
        {{ title }}
      </p>
      <slot />
    </div>
    <button
      v-if="dismissible"
      type="button"
      class="-m-1 rounded p-1 text-muted hover:text-fg"
      :aria-label="t('common.dismiss')"
      @click="emit('dismiss')"
    >
      <Icon
        name="lucide:x"
        class="size-4"
        aria-hidden="true"
      />
    </button>
  </div>
</template>
