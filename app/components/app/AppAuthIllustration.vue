<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Login panel illustration: one video sent to five platforms, each with its own publish time.
// TikTok is shown mid-upload with an animated line. Purely decorative, the content is described via aria-label.
const { t } = useI18n()

type Row = { platform: Platform, time: string, status: 'published' | 'publishing' | 'scheduled' }
const rows: Row[] = [
  { platform: 'youtube', time: '07:00', status: 'published' },
  { platform: 'instagram', time: '12:00', status: 'published' },
  { platform: 'tiktok', time: '19:00', status: 'publishing' },
  { platform: 'facebook', time: '19:30', status: 'scheduled' },
  { platform: 'threads', time: '20:00', status: 'scheduled' },
]

// Connector lines from the middle of the video card to the middle of each platform row (row height 52, gap 12).
const ROW = 52
const GAP = 12
const height = rows.length * ROW + (rows.length - 1) * GAP
const curves = rows.map((_, i) => {
  const y = i * (ROW + GAP) + ROW / 2
  return `M0 ${height / 2} C 50 ${height / 2}, 50 ${y}, 100 ${y}`
})
</script>

<template>
  <div
    role="img"
    :aria-label="t('auth.illustration')"
    class="flex w-full items-center"
  >
    <div class="relative flex aspect-[9/16] h-[280px] shrink-0 flex-col justify-end overflow-hidden rounded-[20px] bg-linear-to-b from-accent to-panel2 p-3.5 shadow-[0_18px_40px_rgba(0,0,0,.35)] ring-1 ring-white/15">
      <span class="absolute inset-0 m-auto inline-flex size-12 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm">
        <Icon
          name="lucide:play"
          class="ml-0.5 size-5 text-white"
          aria-hidden="true"
        />
      </span>
      <span class="tech absolute top-3.5 left-3.5 rounded-md bg-black/30 px-1.5 py-0.5 text-[10px] font-semibold text-white">0:42</span>
      <span class="mb-1.5 h-2 w-4/5 rounded-full bg-white/70" />
      <span class="h-2 w-1/2 rounded-full bg-white/40" />
    </div>

    <svg
      :viewBox="`0 0 100 ${height}`"
      :style="{ height: `${height}px` }"
      class="w-14 shrink-0 xl:w-20"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        v-for="(d, i) in curves"
        :key="i"
        :d="d"
        fill="none"
        stroke-width="1.5"
        stroke-dasharray="4 4"
        vector-effect="non-scaling-stroke"
        :class="{
          'stroke-panel-muted opacity-90': rows[i]!.status === 'published',
          'stroke-accent motion-safe:animate-dash-flow': rows[i]!.status === 'publishing',
          'stroke-panel-muted opacity-40': rows[i]!.status === 'scheduled',
        }"
      />
    </svg>

    <ul class="flex min-w-0 flex-1 flex-col gap-3">
      <li
        v-for="row in rows"
        :key="row.platform"
        class="relative flex h-[52px] items-center gap-3 overflow-hidden rounded-xl py-2 pr-4 pl-2 ring-1"
        :class="row.status === 'publishing' ? 'bg-white/12 ring-accent/60' : 'bg-panel-hover ring-white/10'"
      >
        <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-white">
          <Icon
            :name="PLATFORMS[row.platform].icon"
            class="size-[18px]"
            :class="PLATFORMS[row.platform].text"
            aria-hidden="true"
          />
        </span>
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="truncate text-[13px] font-semibold text-panel-fg">{{ t(`platform.${row.platform}`) }}</span>
          <span class="truncate text-xs text-panel-muted">{{ t(`status.${row.status}`) }}</span>
        </span>
        <span class="tech text-sm font-semibold text-white">{{ row.time }}</span>
        <Icon
          v-if="row.status === 'published'"
          name="lucide:circle-check"
          class="size-[18px] shrink-0 text-accent"
          aria-hidden="true"
        />
        <Icon
          v-else-if="row.status === 'publishing'"
          name="lucide:loader-circle"
          class="size-[18px] shrink-0 text-accent motion-safe:animate-spin"
          aria-hidden="true"
        />
        <Icon
          v-else
          name="lucide:clock"
          class="size-[18px] shrink-0 text-panel-muted"
          aria-hidden="true"
        />
        <span
          v-if="row.status === 'publishing'"
          class="absolute inset-x-0 bottom-0 h-[3px] bg-white/10"
        >
          <span class="block h-full w-[64%] bg-accent motion-safe:animate-upload" />
        </span>
      </li>
    </ul>
  </div>
</template>
