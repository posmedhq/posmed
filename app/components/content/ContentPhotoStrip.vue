<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Photo strip in the composer's Foto mode: numbered photos in a row, drag to reorder, the first
// photo is the cover. Click a photo to adjust it for Instagram in the panel below.
// Photos outside Instagram's limits get an orange border and a ratio label.
import { PHOTO_MAX_COUNT, igRatioOk, type PhotoFit } from '#shared/photos'

const props = defineProps<{ photos: PhotoDraft[], instagram: boolean, instagramNote?: string }>()
const selected = defineModel<number>('selected', { required: true })
const emit = defineEmits<{
  add: [files: File[]]
  remove: [index: number]
  move: [from: number, to: number]
  fit: [index: number, fit: PhotoFit, applyAll: boolean]
  color: [index: number, color: string]
}>()
const { t } = useI18n()
const input = ref<HTMLInputElement>()
const applyAll = ref(true)
const adjustOpen = ref(false)
function openAdjust(i: number) {
  selected.value = i
  adjustOpen.value = true
}

const current = computed(() => props.photos[selected.value] ?? null)
const outOfRange = (p: PhotoDraft) => !!p.width && !igRatioOk(p.width, p.height)
const options = computed<{ value: PhotoFit, label: string }[]>(() => {
  const p = current.value
  if (!p) return []
  const r = fitRatio(p.width, p.height)
  const crop = t('photos.fit.crop', { ratio: r < 1 ? '4:5' : r > 1 ? '1.91:1' : '1:1' })
  return outOfRange(p)
    ? [{ value: 'crop', label: crop }, { value: 'pad', label: t('photos.fit.pad') }, { value: 'skip', label: t('photos.fit.skip') }]
    : [{ value: 'original', label: t('photos.fit.original') }, { value: 'crop', label: crop }, { value: 'pad', label: t('photos.fit.pad') }]
})
const FIT_BADGE: Partial<Record<PhotoFit, string>> = { crop: 'photos.badge.crop', pad: 'photos.badge.pad', skip: 'photos.badge.skip' }

function pick(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  if (files.length) emit('add', files)
  if (input.value) input.value.value = ''
}

// Reordering by drag and drop between photos.
const dragFrom = ref<number | null>(null)
function onDrop(to: number) {
  if (dragFrom.value !== null) emit('move', dragFrom.value, to)
  dragFrom.value = null
}
// Keyboard alternative for reordering.
function onKey(e: KeyboardEvent, i: number) {
  if (e.altKey && e.key === 'ArrowLeft') emit('move', i, i - 1)
  else if (e.altKey && e.key === 'ArrowRight') emit('move', i, i + 1)
  else return
  e.preventDefault()
}
</script>

<template>
  <div class="flex flex-col">
    <div class="flex flex-col gap-2 px-5 pt-5 pb-4">
      <input
        ref="input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic"
        multiple
        class="hidden"
        @change="pick"
      >
      <ol
        class="relative flex gap-2.5 overflow-x-auto p-1"
        :aria-label="t('photos.list')"
      >
        <li
          v-for="(p, i) in photos"
          :key="p.key"
          class="relative shrink-0"
          draggable="true"
          :class="dragFrom === i && 'opacity-40'"
          @dragstart="dragFrom = i"
          @dragend="dragFrom = null"
          @dragover.prevent
          @drop.prevent="onDrop(i)"
        >
          <button
            type="button"
            class="relative block aspect-[4/5] w-24 overflow-hidden rounded-lg bg-box"
            :class="[selected === i && 'outline-2 outline-offset-2 outline-accent', outOfRange(p) && 'ring-2 ring-warn ring-inset']"
            :aria-label="t('photos.photoN', { n: i + 1 })"
            :aria-pressed="selected === i"
            @click="selected = i"
            @keydown="onKey($event, i)"
          >
            <img
              v-if="p.url"
              :src="p.url"
              alt=""
              draggable="false"
              class="pointer-events-none size-full object-cover"
            >
            <span
              v-if="p.uploading"
              class="absolute inset-0 flex items-center justify-center bg-black/30"
            >
              <Icon
                name="lucide:loader-circle"
                class="size-5 animate-spin text-white"
                aria-hidden="true"
              />
            </span>
            <!-- The first photo is the cover, marked right on the image. -->
            <span
              v-if="i === 0 && photos.length > 1"
              class="absolute top-1.5 left-1.5 flex h-[18px] items-center gap-0.5 rounded-full bg-accent px-1.5 text-[10.5px] font-semibold text-white"
            >
              <Icon
                name="lucide:star"
                class="size-2.5"
                aria-hidden="true"
              />
              {{ t('photos.isCover') }}
            </span>
            <span
              v-else
              class="absolute top-1.5 left-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-black/55 px-1 text-[11px] font-semibold text-white"
            >{{ i + 1 }}</span>
            <span
              v-if="p.error"
              class="absolute inset-0 flex items-center justify-center bg-bad/80 p-1 text-center text-[11px] font-semibold text-white"
            >{{ p.error }}</span>
          </button>
          <!-- The adjustment and ratio labels are clickable and open the "Sesuaikan foto ini" panel directly. -->
          <button
            v-if="FIT_BADGE[p.fit] && instagram"
            type="button"
            class="absolute bottom-1 left-1 flex items-center gap-0.5 rounded-full bg-white/90 px-1.5 text-[10.5px] font-semibold text-fg hover:bg-white"
            :aria-label="t('photos.adjustN', { n: i + 1 })"
            @click="openAdjust(i)"
          >
            <Icon
              name="lucide:crop"
              class="size-2.5"
              aria-hidden="true"
            />
            {{ t(FIT_BADGE[p.fit]!) }}
          </button>
          <button
            v-if="outOfRange(p) && instagram"
            type="button"
            class="absolute right-1 bottom-1 rounded-full bg-warn px-1.5 text-[10.5px] font-bold text-white hover:brightness-110"
            :aria-label="t('photos.adjustN', { n: i + 1 })"
            @click="openAdjust(i)"
          >
            {{ ratioLabel(p.width, p.height) }}
          </button>
          <button
            type="button"
            class="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
            :aria-label="t('photos.remove', { n: i + 1 })"
            @click="emit('remove', i)"
          >
            <Icon
              name="lucide:x"
              class="size-3"
              aria-hidden="true"
            />
          </button>
        </li>
        <li
          v-if="photos.length < PHOTO_MAX_COUNT"
          class="shrink-0"
        >
          <button
            type="button"
            class="flex aspect-[4/5] w-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-box text-[11px] font-semibold text-muted hover:border-accent hover:text-accent"
            @click="input?.click()"
          >
            <Icon
              name="lucide:plus"
              class="size-5"
              aria-hidden="true"
            />
            {{ photos.length ? t('photos.add') : t('photos.pick') }}
          </button>
        </li>
      </ol>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p class="mr-auto text-xs text-muted">
          {{ photos.length ? t('photos.hint', { n: photos.length, max: PHOTO_MAX_COUNT }) : t('photos.empty', { max: PHOTO_MAX_COUNT }) }}
        </p>
        <!-- Buttons to reorder the selected photo, besides drag and drop. The first photo is the cover. -->
        <div
          v-if="current"
          class="flex items-center gap-1"
        >
          <!-- The Instagram adjustment opens from a button because it's optional: photos within limits are sent as is,
               photos outside them are center-cropped automatically. -->
          <UiButton
            v-if="instagram && current.width"
            size="sm"
            variant="ghost"
            icon="lucide:crop"
            :class="adjustOpen && 'bg-accent-soft text-accent'"
            :aria-expanded="adjustOpen"
            @click="adjustOpen = !adjustOpen"
          >
            {{ t('photos.adjust') }}
          </UiButton>
          <UiButton
            v-if="photos.length > 1 && selected !== 0"
            size="sm"
            variant="ghost"
            icon="lucide:star"
            @click="emit('move', selected, 0)"
          >
            {{ t('photos.makeCover') }}
          </UiButton>
          <UiButton
            v-if="photos.length > 1"
            size="sm"
            variant="ghost"
            icon="lucide:chevron-left"
            :disabled="selected === 0"
            :aria-label="t('photos.moveLeft')"
            :title="t('photos.moveLeft')"
            @click="emit('move', selected, selected - 1)"
          />
          <UiButton
            v-if="photos.length > 1"
            size="sm"
            variant="ghost"
            icon="lucide:chevron-right"
            :disabled="selected === photos.length - 1"
            :aria-label="t('photos.moveRight')"
            :title="t('photos.moveRight')"
            @click="emit('move', selected, selected + 1)"
          />
        </div>
      </div>
    </div>

    <!-- Instagram adjustments for the selected photo. Facebook always uses the original. -->
    <div
      v-if="adjustOpen && current && current.width && instagram"
      class="mx-5 mb-4 flex flex-col gap-2 rounded-[10px] border px-3.5 py-2.5"
      :class="outOfRange(current) ? 'border-warn-line bg-warn-bg' : 'border-line bg-box'"
    >
      <p class="text-xs text-muted">
        <span class="text-[13px] font-semibold text-fg">{{ t('photos.panelTitle', { n: selected + 1 }) }}</span>
        {{ outOfRange(current) ? t('photos.outOfRange', { ratio: ratioLabel(current.width, current.height) }) : t('photos.inRange', { ratio: ratioLabel(current.width, current.height) }) }}
        <template v-if="instagramNote">
          {{ instagramNote }}
        </template>
      </p>
      <div
        class="flex flex-wrap items-center gap-2"
        role="radiogroup"
        :aria-label="t('photos.panelTitle', { n: selected + 1 })"
      >
        <label
          v-for="o in options"
          :key="o.value"
          class="flex h-9 cursor-pointer items-center gap-2 rounded-control border px-3 text-[13px]"
          :class="current.fit === o.value ? 'border-accent bg-accent-soft font-semibold' : 'border-line bg-surface font-medium'"
        >
          <input
            type="radio"
            class="accent-accent"
            :checked="current.fit === o.value"
            :name="`fit-${current.key}`"
            @change="emit('fit', selected, o.value, applyAll)"
          >
          {{ o.label }}
        </label>
        <span
          v-if="current.fit === 'pad'"
          class="flex items-center gap-1.5"
        >
          <button
            v-for="c in PAD_COLORS"
            :key="c"
            type="button"
            class="size-5 rounded-full border border-line"
            :class="current.color === c && 'outline-2 outline-offset-1 outline-accent'"
            :style="{ background: c }"
            :aria-label="t('photos.padColor', { color: c === '#ffffff' ? t('photos.white') : t('photos.black') })"
            :aria-pressed="current.color === c"
            @click="emit('color', selected, c)"
          />
        </span>
        <label
          v-if="outOfRange(current) && photos.filter(outOfRange).length > 1"
          class="ml-auto flex items-center gap-1.5 text-xs text-muted"
        >
          <input
            v-model="applyAll"
            type="checkbox"
            class="accent-accent"
          >
          {{ t('photos.applyAll') }}
        </label>
      </div>
    </div>
  </div>
</template>
