<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Schedule: Month (default), Week, and List views in the team time zone, filters for brand,
// platform, and status, plus an option to group by post. Cards that haven't been sent can be dragged to another date
// and keep their time. "Geser massal" follows the filters, and calendar subscriptions (iCal) are set up in
// Pengaturan › Notifikasi.
const { t, locale } = useI18n()
useHead({ title: t('nav.schedule') })
const { workspace, horizonDays } = useAuth()
const { parse } = useApiError()
const toast = useToast()
const tz = computed(() => workspace.value?.timezone ?? 'Asia/Jakarta')

type View = 'month' | 'week' | 'list'
// View and status filter can be opened from a link, for example /schedule?status=failed&view=list from Beranda.
const route = useRoute()
const view = ref<View>((['month', 'week', 'list'] as const).find(v => v === route.query.view) ?? 'month')
const views = computed(() => [
  { value: 'month', label: t('schedule.month') },
  { value: 'week', label: t('schedule.week') },
  { value: 'list', label: t('schedule.list') },
])

const today = computed(() => todayInZone(tz.value))
// Reference date: the month shown in Month and List view, the week shown in Week view.
const anchor = ref(todayInZone(tz.value))
const monthStart = computed(() => `${anchor.value.slice(0, 7)}-01`)
const days = computed(() => {
  if (view.value === 'week') return Array.from({ length: 7 }, (_, i) => addDays(mondayOf(anchor.value), i))
  const start = mondayOf(monthStart.value)
  const next = addDays(monthStart.value, 32).slice(0, 7)
  const count = Math.ceil((Date.parse(`${next}-01`) - Date.parse(start)) / 86_400_000 / 7) * 7
  return Array.from({ length: count }, (_, i) => addDays(start, i))
})
const range = computed(() => ({ from: zonedToMs(days.value[0]!, '00:00', tz.value), to: zonedToMs(addDays(days.value.at(-1)!, 1), '00:00', tz.value) }))

function move(step: number) {
  if (view.value === 'week') anchor.value = addDays(anchor.value, step * 7)
  else {
    const [y, m] = monthStart.value.split('-').map(Number) as [number, number]
    anchor.value = new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10)
  }
}
const title = computed(() => view.value === 'week'
  ? `${fmtDay(days.value[0]!)} – ${fmtDay(days.value[6]!)}`
  : new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${monthStart.value}T00:00:00Z`)))
const fmtDay = (date: string) => new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00Z`))
const weekdays = computed(() => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', weekday: 'short' }).format(new Date(Date.UTC(2026, 10, 2 + i)))))

const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const brandFilter = ref('')
const brandOptions = computed(() => [{ value: '', label: t('videos.allBrands') }, ...(brandData.value?.brands ?? []).map(b => ({ value: b.id, label: b.name }))])
const statusFilter = ref('')
const STATUS_GROUPS: Record<string, string[]> = {
  scheduled: ['scheduled', 'publishing', 'blocked_unverified'],
  draft: ['draft'],
  published: ['published'],
  waiting: ['awaiting_manual'],
  failed: ['failed', 'expired'],
}
if (typeof route.query.status === 'string' && route.query.status in STATUS_GROUPS) statusFilter.value = route.query.status
const statusOptions = computed(() => [{ value: '', label: t('schedule.allStatus') }, ...Object.keys(STATUS_GROUPS).map(k => ({ value: k, label: t(`schedule.statusGroups.${k}`) }))])
const PLATFORM_LIST: Platform[] = ['youtube', 'instagram', 'tiktok', 'facebook', 'threads']
// Only platforms the team can use get a filter chip: an app is set up, or a brand already has an account there
// (so older posts stay filterable after an app is removed). A single platform needs no filter at all.
const { ready } = usePlatformApps()
const shownPlatforms = computed(() => PLATFORM_LIST.filter(p => ready(p) || (brandData.value?.brands ?? []).some(b => b.channels.some(c => c.platform === p))))
// A select like the brand and status filters: one platform or all of them.
const platformFilter = ref<Platform | ''>('')
const hidden = computed(() => new Set(platformFilter.value ? PLATFORM_LIST.filter(p => p !== platformFilter.value) : []))
const platformOptions = computed(() => [
  { value: '', label: t('schedule.allPlatforms') },
  ...shownPlatforms.value.map(p => ({ value: p, label: t(`platform.${p}`) })),
])
const grouped = ref(true)

const { data, pending, refresh } = await useFetch<{ targets: ScheduleItem[] }>('/api/schedule', {
  query: computed(() => ({ ...range.value, brand: brandFilter.value || undefined })),
})
const visible = computed(() => (data.value?.targets ?? []).filter(item =>
  !hidden.value.has(item.platform) && (!statusFilter.value || STATUS_GROUPS[statusFilter.value]!.includes(item.status))))

// One card per target, or one card per post per day when grouped.
const byDay = computed(() => cardsByDay(visible.value, tz.value, grouped.value, t('videos.untitled')))
const MAX_CARDS = 4
const expanded = ref<Set<string>>(new Set())

// Drag a card to another date. Each target keeps its time, only the date moves.
const clashText = useClashText()
const dragging = ref<ScheduleCard | null>(null)
// Drop targets are limited to today through the plan limit, same as the date picker in the form.
const maxDay = computed(() => addDays(today.value, horizonDays.value))
const canDrop = (day: string) => day >= today.value && day <= maxDay.value
const over = ref('')
async function dropOn(day: string) {
  const card = dragging.value
  dragging.value = null
  over.value = ''
  if (!card || !canDrop(day)) return
  const from = zonedParts(card.at, tz.value).date
  if (from === day) return
  try {
    const clashes: ClashInfo[] = []
    for (const item of card.items) {
      const { time } = zonedParts(item.scheduledAt, tz.value)
      const res = await $fetch<{ clash: ClashInfo | null }>(`/api/targets/${item.id}` as string, { method: 'PATCH', body: { scheduledAt: zonedToMs(day, time, tz.value), source: 'drag' } })
      if (res.clash) clashes.push(res.clash)
    }
    toast.show(t('schedule.moved', { from: fmtDay(from), to: fmtDay(day) }), 'ok')
    // Move it anyway, but warn when the same account already has a post within 30 minutes.
    for (const c of clashes) toast.show(clashText.long(c, tz.value), 'info', 9000)
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  await refresh()
}

// "Geser massal". Scope follows the brand and platform filters, plus a date range in the team time zone.
const shiftOpen = ref(false)
const shiftN = ref('1')
const shiftUnit = ref<'day' | 'week'>('day')
const shiftDir = ref<'later' | 'earlier'>('later')
const shiftFrom = ref(todayInZone(tz.value))
const shiftTo = ref('')
const shiftCount = ref<number | null>(null)
const shifting = ref(false)
const shiftBody = computed(() => {
  const n = Math.max(1, Math.min(365, Math.floor(Number(shiftN.value) || 1)))
  const days = n * (shiftUnit.value === 'week' ? 7 : 1) * (shiftDir.value === 'earlier' ? -1 : 1)
  return {
    days,
    from: zonedToMs(shiftFrom.value || today.value, '00:00', tz.value),
    to: shiftTo.value ? zonedToMs(addDays(shiftTo.value, 1), '00:00', tz.value) : null,
    brandId: brandFilter.value || null,
    platforms: hidden.value.size ? PLATFORM_LIST.filter(p => !hidden.value.has(p)) : null,
  }
})
watch([shiftOpen, shiftBody], async () => {
  if (!shiftOpen.value) return
  shiftCount.value = null
  try {
    const res = await $fetch<{ count: number }>('/api/targets/shift', { method: 'POST', body: { ...shiftBody.value, dryRun: true } })
    shiftCount.value = res.count
  }
  catch {
    shiftCount.value = 0
  }
}, { deep: true })
async function applyShift() {
  shifting.value = true
  try {
    const res = await $fetch<{ shifted: string[], skipped: { targetId: string, code: string }[] }>('/api/targets/shift', { method: 'POST', body: shiftBody.value })
    toast.show(res.skipped.length
      ? t('schedule.shift.doneSome', { n: res.shifted.length, skipped: res.skipped.length })
      : t('schedule.shift.done', { n: res.shifted.length }), res.shifted.length ? 'ok' : 'bad')
    shiftOpen.value = false
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    shifting.value = false
    await refresh()
  }
}

const listDays = computed(() => days.value.filter(d => (view.value !== 'list' || d.slice(0, 7) === monthStart.value.slice(0, 7)) && byDay.value[d]?.length))
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="mr-auto">
        {{ t('nav.schedule') }}
      </h1>
      <UiTabs
        v-model="view"
        :tabs="views"
        :label="t('schedule.view')"
      />
      <div class="flex items-center gap-1">
        <UiButton
          size="sm"
          icon="lucide:chevron-left"
          :aria-label="view === 'week' ? t('schedule.prev') : t('schedule.prevMonth')"
          @click="move(-1)"
        />
        <button
          type="button"
          class="h-8 min-w-36 rounded-control border border-line bg-surface px-3 text-[13px] font-semibold"
          :title="t('schedule.backToToday')"
          @click="anchor = today"
        >
          {{ title }}
        </button>
        <UiButton
          size="sm"
          icon="lucide:chevron-right"
          :aria-label="view === 'week' ? t('schedule.next') : t('schedule.nextMonth')"
          @click="move(1)"
        />
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <div class="w-44">
        <UiSelect
          v-model="brandFilter"
          :options="brandOptions"
          :aria-label="t('videos.filterBrand')"
        />
      </div>
      <div
        v-if="shownPlatforms.length > 1"
        class="w-40"
      >
        <UiSelect
          v-model="platformFilter"
          :options="platformOptions"
          :aria-label="t('schedule.filterPlatform')"
        />
      </div>
      <div class="w-40">
        <UiSelect
          v-model="statusFilter"
          :options="statusOptions"
          :aria-label="t('schedule.filterStatus')"
        />
      </div>
      <UiCheckbox
        v-model="grouped"
        :label="t('schedule.groupByPost')"
      />
      <UiSpinner
        v-if="pending"
        class="size-4"
      />
      <span class="ml-auto text-xs text-muted">{{ tz }}</span>
      <UiButton
        size="sm"
        icon="lucide:calendar-range"
        :aria-expanded="shiftOpen"
        @click="shiftOpen = !shiftOpen"
      >
        {{ t('schedule.shift.open') }}
      </UiButton>
      <NuxtLink
        to="/settings/notifications#kalender"
        class="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[13px] font-medium hover:bg-box"
      >
        <Icon
          name="lucide:calendar-plus"
          class="size-4"
          aria-hidden="true"
        />
        {{ t('schedule.subscribe') }}
      </NuxtLink>
    </div>

    <!-- "Geser massal", following the brand and platform filters above. The number of posts that will move is counted
         live. -->
    <form
      v-if="shiftOpen"
      class="flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface p-3 text-sm shadow-card"
      @submit.prevent="applyShift"
    >
      <span class="font-semibold">{{ t('schedule.shift.title') }}</span>
      <span class="w-16"><UiInput
        v-model="shiftN"
        type="number"
        min="1"
        max="365"
        class="tech text-center"
        :aria-label="t('schedule.shift.amount')"
      /></span>
      <span class="w-28"><UiSelect
        v-model="shiftUnit"
        :options="[{ value: 'day', label: t('schedule.shift.days') }, { value: 'week', label: t('schedule.shift.weeks') }]"
        :aria-label="t('schedule.shift.unit')"
      /></span>
      <span class="w-48"><UiSelect
        v-model="shiftDir"
        :options="[{ value: 'later', label: t('schedule.shift.later') }, { value: 'earlier', label: t('schedule.shift.earlier') }]"
        :aria-label="t('schedule.shift.direction')"
      /></span>
      <span class="text-muted">{{ t('schedule.shift.from') }}</span>
      <span class="w-40"><UiInput
        v-model="shiftFrom"
        type="date"
        :min="today"
        :aria-label="t('schedule.shift.fromLabel')"
      /></span>
      <span class="text-muted">{{ t('schedule.shift.to') }}</span>
      <span class="w-40"><UiInput
        v-model="shiftTo"
        type="date"
        :min="shiftFrom"
        :aria-label="t('schedule.shift.toLabel')"
      /></span>
      <span
        class="basis-full text-xs"
        :class="shiftCount ? 'text-muted' : 'text-warn'"
      >{{ shiftCount === null ? t('common.loading') : t('schedule.shift.count', { n: shiftCount }) }} {{ t('schedule.shift.scope') }}</span>
      <span class="flex basis-full justify-end gap-2">
        <UiButton
          size="sm"
          @click="shiftOpen = false"
        >
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :loading="shifting"
          :disabled="!shiftCount"
        >
          {{ t('schedule.shift.apply') }}
        </UiButton>
      </span>
    </form>

    <!-- Month and Week: calendar grid. Scrolls sideways on narrow screens. -->
    <div
      v-if="view !== 'list'"
      class="relative overflow-x-auto rounded-card border border-line bg-surface shadow-card"
    >
      <div class="grid min-w-[840px] grid-cols-7">
        <div
          v-for="(w, i) in weekdays"
          :key="w"
          class="border-b border-line px-3 py-2.5 text-xs font-semibold tracking-wide text-muted uppercase"
          :class="i < 6 && 'border-r border-r-line/60'"
        >
          {{ w }}
        </div>
        <section
          v-for="(d, i) in days"
          :key="d"
          class="flex flex-col gap-1 border-b border-line/60 p-1.5"
          :class="[
            (i + 1) % 7 && 'border-r border-r-line/60',
            view === 'week' ? 'min-h-72' : 'min-h-[118px]',
            d.slice(0, 7) !== monthStart.slice(0, 7) && view === 'month' && 'bg-bg text-muted',
            d < today && 'cal-past',
            over === d && 'bg-accent-soft outline-2 -outline-offset-2 outline-accent outline-dashed',
          ]"
          :aria-label="fmtDay(d)"
          @dragover.prevent="dragging && canDrop(d) && (over = d)"
          @dragleave="over === d && (over = '')"
          @drop.prevent="dropOn(d)"
        >
          <span
            class="inline-flex size-6 items-center justify-center self-end rounded-full text-xs font-semibold"
            :class="d === today && 'bg-accent text-accent-fg'"
          >{{ Number(d.slice(8)) }}</span>
          <ScheduleCard
            v-for="c in (expanded.has(d) ? byDay[d] : byDay[d]?.slice(0, MAX_CARDS)) ?? []"
            :key="c.key"
            :card="c"
            :tz="tz"
            :show-time="view === 'week'"
            draggable
            :faded="dragging?.key === c.key"
            @dragstart="dragging = c"
            @dragend="dragging = null; over = ''"
          />
          <button
            v-if="(byDay[d]?.length ?? 0) > MAX_CARDS && !expanded.has(d)"
            type="button"
            class="px-1.5 text-left text-[11px] font-medium text-accent hover:underline"
            @click="expanded = new Set([...expanded, d])"
          >
            {{ t('schedule.more', { n: byDay[d]!.length - MAX_CARDS }) }}
          </button>
        </section>
      </div>
    </div>

    <!-- List: grouped by day, in time order. -->
    <UiCard
      v-else
      :padded="false"
    >
      <UiEmpty
        v-if="!listDays.length"
        illustration="schedule"
        :title="t('schedule.emptyTitle')"
        :description="t('schedule.emptyBody')"
      />
      <div
        v-for="d in listDays"
        :key="d"
        class="border-b border-line last:border-0"
      >
        <h2
          class="bg-box/50 px-4 py-2 text-xs font-semibold"
          :class="d === today ? 'text-accent' : 'text-muted'"
        >
          {{ fmtDay(d) }}
        </h2>
        <NuxtLink
          v-for="c in byDay[d]"
          :key="c.key"
          :to="`/video/${c.contentId}`"
          class="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-accent-soft"
        >
          <span class="tech w-12 text-xs font-semibold">{{ zonedParts(c.at, tz).time }}</span>
          <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ c.title }}</span>
          <span
            v-for="item in c.items"
            :key="item.id"
            class="flex items-center gap-1"
          >
            <UiPlatformChip
              :platform="item.platform"
              compact
            />
            <UiStatusChip
              :status="item.status"
              :published-at="item.publishedAt"
              :held="isHeld(item.status, item.brand)"
            />
          </span>
        </NuxtLink>
      </div>
    </UiCard>

    <p
      v-if="view !== 'list' && visible.length"
      class="text-xs text-muted"
    >
      {{ t('schedule.dragHint') }}
    </p>
    <p
      v-else-if="view !== 'list' && !pending"
      class="text-sm text-muted"
    >
      {{ t('schedule.emptyMonth') }}
      <NuxtLink
        to="/video/new"
        class="font-medium text-accent hover:underline"
      >{{ t('create.title') }}</NuxtLink>
    </p>
  </div>
</template>

<style scoped>
/* Past days get hatching like the mockup and can't be drop targets. */
.cal-past {
  background-image: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--line) 60%, transparent) 6px 7px);
}
</style>
