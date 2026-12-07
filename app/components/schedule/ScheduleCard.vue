<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Card for one post (or one target) in the Jadwal calendar and Beranda. Draggable cards use the browser's native
// drag, wired up in the parent page.
const props = defineProps<{ card: ScheduleCard, tz: string, showTime?: boolean, draggable?: boolean, faded?: boolean }>()
const emit = defineEmits<{ dragstart: [], dragend: [] }>()
const { t } = useI18n()

const TONE: Record<ScheduleCard['tone'], string> = {
  'ok': 'border-l-[3px] border-l-ok',
  'warn': 'border-l-[3px] border-l-warn bg-warn-bg',
  'bad': 'border-l-[3px] border-l-bad bg-bad-bg',
  '': '',
}
const title = computed(() => `${props.card.title} · ${props.card.items.map(i => `${t(`platform.${i.platform}`)} ${zonedParts(i.scheduledAt, props.tz).time} (${t(isHeld(i.status, i.brand) ? 'status.held' : `status.${i.status}`)})`).join(', ')}`)
const held = computed(() => props.card.items.some(i => isHeld(i.status, i.brand)))
</script>

<template>
  <NuxtLink
    :to="`/video/${card.contentId}`"
    :draggable="draggable && card.movable"
    class="flex min-w-0 items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 text-[11.5px] text-fg hover:border-muted"
    :class="[TONE[card.tone], draggable && card.movable ? 'cursor-grab' : 'cursor-pointer', faded && 'opacity-40']"
    :title="title"
    @dragstart="emit('dragstart')"
    @dragend="emit('dragend')"
  >
    <UiPlatformChip
      v-for="item in card.items"
      :key="item.id"
      :platform="item.platform"
      compact
    />
    <span
      v-if="showTime"
      class="tech shrink-0 font-semibold"
    >{{ zonedParts(card.at, tz).time }}</span>
    <span class="min-w-0 flex-1 truncate">{{ card.title }}</span>
    <Icon
      v-if="held"
      name="lucide:circle-pause"
      class="size-3 shrink-0 text-warn"
      :aria-label="t('status.held')"
    />
  </NuxtLink>
</template>
