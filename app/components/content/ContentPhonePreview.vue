<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Approximate look of the video on a phone: thin black modern frame (screen ratio and corners like an iPhone 15)
// with status bar, pill-shaped notch, full-screen 9:16 video, account name and caption at the bottom like a short-video
// feed. Each app looks different and can change, so it's labeled as an approximation, not an exact match.
// time fills the status bar clock, usually that account's publish time.
defineProps<{ videoSrc: string | null, handle: string | null, caption: string, title?: string | null, time?: string | null }>()
const { t } = useI18n()
</script>

<template>
  <figure class="mx-auto flex w-[88%] flex-col items-center gap-3">
    <!-- Thin black frame. Light screen until there's a video, dark once the video shows. -->
    <div class="w-full rounded-[40px] bg-black p-[3px]">
      <div
        class="relative aspect-[9/19.5] w-full overflow-hidden rounded-[37px]"
        :class="videoSrc ? 'bg-black text-white' : 'bg-bg text-fg'"
      >
        <video
          v-if="videoSrc"
          :src="videoSrc"
          muted
          loop
          playsinline
          autoplay
          preload="metadata"
          class="absolute inset-0 size-full object-cover"
          :aria-label="t('preview.video')"
        />
        <!-- No video yet: the screen shows a prompt to pick one instead of staying blank. -->
        <div
          v-else
          class="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 pb-16 text-center text-muted"
        >
          <Icon
            name="lucide:clapperboard"
            class="size-8"
            aria-hidden="true"
          />
          <span class="text-xs">{{ t('preview.noVideo') }}</span>
        </div>

        <!-- Status bar and notch. Decoration only, so hidden from screen readers. -->
        <div
          class="pointer-events-none absolute inset-x-0 top-0 flex h-11 items-center justify-between px-6 text-[12px] font-semibold"
          :class="videoSrc && '[text-shadow:0_1px_2px_rgb(0_0_0/0.5)]'"
          aria-hidden="true"
        >
          <span class="tech w-14">{{ time || '09:41' }}</span>
          <span class="absolute top-2.5 left-1/2 h-[22px] w-[30%] -translate-x-1/2 rounded-full bg-black" />
          <span class="flex w-14 items-center justify-end gap-1">
            <svg
              viewBox="0 0 18 12"
              class="h-[10px] w-[15px]"
              fill="currentColor"
            >
              <rect
                x="0"
                y="8"
                width="3"
                height="4"
                rx="1"
              />
              <rect
                x="5"
                y="5.5"
                width="3"
                height="6.5"
                rx="1"
              />
              <rect
                x="10"
                y="3"
                width="3"
                height="9"
                rx="1"
              />
              <rect
                x="15"
                y="0"
                width="3"
                height="12"
                rx="1"
              />
            </svg>
            <svg
              viewBox="0 0 26 12"
              class="h-[11px] w-[22px]"
            >
              <rect
                x="0.75"
                y="0.75"
                width="21.5"
                height="10.5"
                rx="3"
                fill="none"
                stroke="currentColor"
                stroke-opacity="0.5"
                stroke-width="1.5"
              />
              <rect
                x="2.5"
                y="2.5"
                width="15"
                height="7"
                rx="1.5"
                fill="currentColor"
              />
              <path
                d="M24 4.2v3.6a1.8 1.8 0 0 0 0-3.6z"
                fill="currentColor"
                fill-opacity="0.5"
              />
            </svg>
          </span>
        </div>

        <!-- Text over the video gets a shadow so it stays readable on bright frames, like in the real apps. -->
        <div
          class="absolute inset-x-3.5 bottom-7 flex flex-col gap-0.5 pr-8 text-[12px] leading-snug"
          :class="videoSrc && '[text-shadow:0_1px_2px_rgb(0_0_0/0.8)]'"
        >
          <span
            v-if="handle"
            class="font-semibold"
          >{{ handle }}</span>
          <span
            v-if="title"
            class="line-clamp-2 font-semibold"
          >{{ title }}</span>
          <span class="line-clamp-2 whitespace-pre-line">{{ caption || t('preview.noCaption') }}</span>
        </div>
        <span
          class="absolute bottom-2 left-1/2 h-1 w-1/3 -translate-x-1/2 rounded-full"
          :class="videoSrc ? 'bg-white/80' : 'bg-fg/30'"
          aria-hidden="true"
        />
      </div>
    </div>
    <figcaption class="text-center text-xs text-muted">
      {{ t('preview.label') }}
    </figcaption>
  </figure>
</template>
