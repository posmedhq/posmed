<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Video list with per-account status. Used on the Video page and in brand details.
// grid shows 9:16 cards, easier to scan by picture when there are many videos. Three across on phones, like a
// profile grid, so a card is not most of the screen.
const props = defineProps<{ contents: ContentView[], hideBrand?: boolean, layout?: 'list' | 'grid' }>()
const { t, locale } = useI18n()
const tz = (c: ContentView) => c.brand?.timezone ?? 'Asia/Jakarta'
const firstAt = (c: ContentView) => c.targets[0]?.publishedAt ?? c.targets[0]?.scheduledAt ?? c.createdAt
// Time alone for today in the brand's zone, otherwise the full weekday, date and time ("Rabu, 25 Nov 11:28").
// The year only shows when it isn't this year, the same way most calendars and inboxes do it.
function when(at: number, zone: string) {
  const p = zonedParts(at, zone)
  const today = todayInZone(zone)
  if (p.date === today) return p.time
  const year = p.date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' as const }
  const date = new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'short', ...year, timeZone: zone }).format(at)
  return `${date} ${p.time}`
}
</script>

<template>
  <ul
    v-if="layout === 'grid'"
    class="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-3"
  >
    <li
      v-for="c in props.contents"
      :key="c.id"
    >
      <NuxtLink
        :to="`/video/${c.id}`"
        class="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition-colors hover:border-accent"
      >
        <!-- 3:4 instead of the video's own 9:16, so the grid isn't too tall. Covers are cropped, never stretched, and
             the focus sits a bit above center where titles usually are. -->
        <span
          class="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden bg-box"
          :class="c.mediaDeletedAt ? 'opacity-60' : ''"
        >
          <img
            v-if="contentThumb(c)"
            :src="contentThumb(c)!"
            alt=""
            loading="lazy"
            class="size-full object-cover object-[center_30%]"
          >
          <Icon
            v-else
            name="lucide:clapperboard"
            class="size-6 text-muted"
            aria-hidden="true"
          />
          <UiAvatar
            v-if="!hideBrand"
            :name="c.brand?.name ?? '?'"
            :src="c.brand?.logoUrl ?? undefined"
            size="sm"
            class="absolute top-2 left-2"
          />
        </span>
        <span class="flex flex-1 flex-col gap-1 p-2 sm:gap-1.5 sm:p-3">
          <span class="truncate text-xs font-semibold sm:text-sm">{{ contentName(c) || t('videos.untitled') }}</span>
          <span class="tech truncate text-[11px] text-muted sm:text-xs">{{ when(firstAt(c), tz(c)) }}</span>
          <span class="flex flex-wrap items-center gap-1.5">
            <span
              v-for="tg in c.targets"
              :key="tg.id"
              class="flex items-center gap-1"
            >
              <UiPlatformChip
                :platform="tg.platform"
                compact
              />
              <UiStatusChip
                :status="tg.status"
                :published-at="tg.publishedAt"
                :held="isHeld(tg.status, c.brand)"
              />
            </span>
          </span>
          <span
            v-if="c.mediaDeletedAt"
            class="text-xs text-muted"
          >{{ t('videos.mediaDeletedShort') }}</span>
        </span>
      </NuxtLink>
    </li>
  </ul>
  <ul
    v-else
    class="divide-y divide-line overflow-hidden rounded-card"
  >
    <li
      v-for="c in props.contents"
      :key="c.id"
    >
      <NuxtLink
        :to="`/video/${c.id}`"
        class="flex flex-col gap-2 bg-surface px-4 py-3 transition-colors hover:bg-accent-soft sm:flex-row sm:items-center sm:gap-4"
      >
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <!-- 9:16 thumbnail with the brand logo as a corner badge, so the logo needs no column of its own.
               Stays after retention deletes the video, marked with a dashed border. -->
          <span class="relative shrink-0">
            <span
              class="flex h-16 w-9 items-center justify-center overflow-hidden rounded-md bg-box"
              :class="c.mediaDeletedAt ? 'outline-1 outline-offset-1 outline-line outline-dashed' : ''"
            >
              <img
                v-if="contentThumb(c)"
                :src="contentThumb(c)!"
                alt=""
                loading="lazy"
                class="size-full object-cover"
              >
              <Icon
                v-else
                name="lucide:clapperboard"
                class="size-4 text-muted"
                aria-hidden="true"
              />
            </span>
            <UiAvatar
              v-if="!hideBrand"
              :name="c.brand?.name ?? '?'"
              :src="c.brand?.logoUrl ?? undefined"
              size="sm"
              class="absolute -right-2.5 -bottom-1.5 ring-2 ring-surface"
            />
          </span>
          <div class="flex min-w-0 flex-col gap-0.5 pl-1">
            <span class="truncate text-sm font-semibold">{{ contentName(c) || t('videos.untitled') }}</span>
            <span
              v-if="!hideBrand || c.mediaDeletedAt"
              class="truncate text-xs text-muted"
            >
              <template v-if="!hideBrand">{{ c.brand?.name }}</template>
              <template v-if="!hideBrand && c.mediaDeletedAt"> · </template>
              <template v-if="c.mediaDeletedAt">{{ t('videos.mediaDeletedShort') }}</template>
            </span>
          </div>
        </div>
        <div class="flex shrink-0 flex-col gap-1.5 pl-12 sm:items-end sm:pl-0">
          <span
            v-for="tg in c.targets"
            :key="tg.id"
            class="flex items-center gap-1.5"
          >
            <UiPlatformChip
              :platform="tg.platform"
              compact
            />
            <span
              v-if="tg.format === 'story'"
              class="rounded-full bg-accent-soft px-1.5 text-[10.5px] font-semibold text-accent"
            >{{ t('story.story') }}</span>
            <UiStatusChip
              :status="tg.status"
              :published-at="tg.publishedAt"
              :held="isHeld(tg.status, c.brand)"
            />
            <span class="tech w-40 text-right text-xs text-muted max-sm:w-auto max-sm:text-left">{{ when(tg.publishedAt ?? tg.scheduledAt, tz(c)) }}</span>
          </span>
        </div>
      </NuxtLink>
    </li>
  </ul>
</template>
