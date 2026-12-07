<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Approximate look of a photo post on a phone, like the Instagram or Facebook feed: account name, photo with its
// number and carousel dots (Instagram) or a collage (Facebook), then the caption. On Instagram the photo is shown with
// its adjustment (crop or plain background), and the crop position can be dragged below the frame. Facebook always
// uses the original photo.
import { IG_RATIO_MAX, IG_RATIO_MIN } from '#shared/photos'

const props = defineProps<{ photos: PhotoDraft[], platform: 'instagram' | 'facebook', handle: string | null, caption: string, time?: string | null }>()
const selected = defineModel<number>('selected', { required: true })
const emit = defineEmits<{ pos: [index: number, pos: number] }>()
const { t } = useI18n()

const current = computed(() => props.photos[selected.value] ?? null)
const ig = computed(() => props.platform === 'instagram')
// Photo box ratio. Instagram follows the version that will be sent, Facebook the original within sane feed limits.
const boxRatio = computed(() => {
  const p = current.value
  if (!p?.width) return 4 / 5
  const r = p.width / p.height
  if (ig.value && (p.fit === 'crop' || p.fit === 'pad')) return fitRatio(p.width, p.height)
  return Math.min(IG_RATIO_MAX, Math.max(IG_RATIO_MIN, r))
})
const imgStyle = computed(() => {
  const p = current.value
  if (!p) return {}
  if (ig.value && p.fit === 'pad') return { objectFit: 'contain' as const, background: p.color }
  if (ig.value && p.fit === 'crop') {
    const tall = p.width / p.height < boxRatio.value
    return { objectFit: 'cover' as const, objectPosition: tall ? `50% ${p.pos * 100}%` : `${p.pos * 100}% 50%` }
  }
  // Originals taller than 4:5 or wider than 1.91:1 are center-cropped like in the feed, no black bars. The full photo
  // still gets sent, and the platform shows it in full when tapped.
  return { objectFit: 'cover' as const }
})
// Facebook shows multi-photo posts as a collage, not a carousel: two photos side by side, three or more as one big
// photo on top with the rest below, and the fifth photo onward collapses into +N.
const fbGrid = computed(() => !ig.value && props.photos.length > 1)
const gridBelow = computed(() => props.photos.slice(1, 4))
const hiddenCount = computed(() => Math.max(0, props.photos.length - 4))
const step = (d: number) => {
  selected.value = Math.min(props.photos.length - 1, Math.max(0, selected.value + d))
}
</script>

<template>
  <figure class="mx-auto flex w-[88%] flex-col items-center gap-3">
    <div class="w-full rounded-[40px] bg-black p-[3px]">
      <div class="relative flex aspect-[9/19.5] w-full flex-col overflow-hidden rounded-[37px] bg-white text-[#122421]">
        <div
          class="pointer-events-none flex h-11 shrink-0 items-center px-6 text-[12px] font-semibold"
          aria-hidden="true"
        >
          <span class="tech">{{ time || '09:41' }}</span>
          <span class="absolute top-2.5 left-1/2 h-[22px] w-[30%] -translate-x-1/2 rounded-full bg-black" />
        </div>
        <div class="flex items-center gap-2 px-3 pb-2">
          <span class="size-6 rounded-full bg-accent-soft" />
          <b class="truncate text-xs">{{ handle || t('preview.account') }}</b>
        </div>

        <!-- Facebook collage. Clicking a photo selects it in the strip. -->
        <div
          v-if="fbGrid"
          class="grid w-full shrink-0 gap-0.5"
        >
          <div
            v-if="photos.length === 2"
            class="grid aspect-square grid-cols-2 gap-0.5"
          >
            <button
              v-for="(p, i) in photos"
              :key="p.key"
              type="button"
              class="overflow-hidden bg-box"
              :aria-label="t('photos.photoN', { n: i + 1 })"
              @click="selected = i"
            >
              <img
                v-if="p.url"
                :src="p.url"
                alt=""
                class="size-full object-cover"
              >
            </button>
          </div>
          <template v-else>
            <button
              type="button"
              class="aspect-[4/3] overflow-hidden bg-box"
              :aria-label="t('photos.photoN', { n: 1 })"
              @click="selected = 0"
            >
              <img
                v-if="photos[0]?.url"
                :src="photos[0].url"
                alt=""
                class="size-full object-cover"
              >
            </button>
            <div
              class="grid gap-0.5"
              :style="{ gridTemplateColumns: `repeat(${gridBelow.length}, minmax(0, 1fr))` }"
            >
              <button
                v-for="(p, i) in gridBelow"
                :key="p.key"
                type="button"
                class="relative aspect-square overflow-hidden bg-box"
                :aria-label="t('photos.photoN', { n: i + 2 })"
                @click="selected = i + 1"
              >
                <img
                  v-if="p.url"
                  :src="p.url"
                  alt=""
                  class="size-full object-cover"
                >
                <span
                  v-if="hiddenCount && i === gridBelow.length - 1"
                  class="absolute inset-0 flex items-center justify-center bg-black/50 text-lg font-semibold text-white"
                >+{{ hiddenCount }}</span>
              </button>
            </div>
          </template>
        </div>
        <div
          v-else-if="current?.url && !(ig && current.fit === 'skip')"
          class="relative w-full shrink-0 overflow-hidden"
          :style="{ aspectRatio: String(boxRatio) }"
        >
          <img
            :src="current.url"
            :alt="t('photos.photoN', { n: selected + 1 })"
            class="size-full"
            :style="imgStyle"
          >
          <span
            v-if="photos.length > 1"
            class="absolute top-2 right-2 rounded-full bg-black/55 px-2 text-[11px] font-semibold text-white"
          >{{ selected + 1 }}/{{ photos.length }}</span>
          <template v-if="photos.length > 1">
            <button
              v-if="selected > 0"
              type="button"
              class="absolute top-1/2 left-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow"
              :aria-label="t('photos.prev')"
              @click="step(-1)"
            >
              <Icon
                name="lucide:chevron-left"
                class="size-4"
                aria-hidden="true"
              />
            </button>
            <button
              v-if="selected < photos.length - 1"
              type="button"
              class="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow"
              :aria-label="t('photos.next')"
              @click="step(1)"
            >
              <Icon
                name="lucide:chevron-right"
                class="size-4"
                aria-hidden="true"
              />
            </button>
          </template>
        </div>
        <div
          v-else
          class="flex aspect-[4/5] w-full shrink-0 flex-col items-center justify-center gap-2 bg-box px-6 text-center text-muted"
        >
          <Icon
            :name="ig && current?.fit === 'skip' ? 'lucide:circle-slash' : 'lucide:images'"
            class="size-8"
            aria-hidden="true"
          />
          <span class="text-xs">{{ ig && current?.fit === 'skip' ? t('photos.skippedPreview') : t('photos.noPhoto') }}</span>
        </div>

        <div
          v-if="photos.length > 1 && !fbGrid"
          class="flex justify-center gap-1 py-2"
          aria-hidden="true"
        >
          <span
            v-for="(p, i) in photos"
            :key="p.key"
            class="size-1.5 rounded-full"
            :class="i === selected ? 'bg-accent' : 'bg-line'"
          />
        </div>
        <p
          class="line-clamp-4 px-3 text-[11.5px] leading-[15px] whitespace-pre-line"
          :class="fbGrid ? 'pt-2' : 'pt-1'"
        >
          <b>{{ handle || t('preview.account') }}</b> {{ caption || t('preview.noCaption') }}
        </p>
      </div>
    </div>

    <!-- Instagram crop position. -->
    <label
      v-if="ig && current?.fit === 'crop'"
      class="flex w-full flex-col gap-1 rounded-[10px] bg-box px-3 py-2 text-xs"
    >
      <span class="font-semibold">{{ t('photos.cropPos') }}</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        class="accent-accent"
        :value="current.pos"
        @input="emit('pos', selected, Number(($event.target as HTMLInputElement).value))"
      >
    </label>
    <figcaption class="text-center text-xs text-muted">
      {{ ig ? t('photos.previewIg') : t('photos.previewFb') }}
    </figcaption>
  </figure>
</template>
