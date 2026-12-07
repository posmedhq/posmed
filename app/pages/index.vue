<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Home: four headline numbers, YouTube upload quota, 14-day video stock, items that need action
// (TikTok inbox and failures), and a 7-day calendar starting today. All in the team time zone.
const { t, locale } = useI18n()
useHead({ title: t('nav.home') })
const { workspace } = useAuth()
const { parse } = useApiError()
const toast = useToast()
const tz = computed(() => workspace.value?.timezone ?? 'Asia/Jakarta')
const today = computed(() => todayInZone(tz.value))

interface Dashboard {
  counts: { upcoming: number, manual: number, failed: number }
  attention: ScheduleItem[]
  pausedBrands: { id: string, name: string, held: number }[]
  lastContentAt: number | null
  setup: { channels: number, brands: number }
  youtubeQuota: { uploads: number, limit: number, resetAt: number, exhausted: boolean } | null
  plan: PlanUsage | null
}
const STOCK_DAYS = 14
const { data, refresh } = await useFetch<Dashboard>('/api/dashboard')
const { data: schedule, refresh: refreshSchedule } = await useFetch<{ targets: ScheduleItem[] }>('/api/schedule', {
  query: computed(() => ({ from: zonedToMs(today.value, '00:00', tz.value), to: zonedToMs(addDays(today.value, STOCK_DAYS), '00:00', tz.value) })),
})
const items = computed(() => (schedule.value?.targets ?? []).filter(i => i.status !== 'cancelled'))

const { data: onboarding } = await useFetch<{ done: number, total: number, complete: boolean }>('/api/onboarding')
const stock = computed(() => videoStock(items.value, today.value, tz.value, STOCK_DAYS))
const fmtDay = (date: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat(locale.value, { timeZone: 'UTC', ...opts }).format(new Date(`${date}T00:00:00Z`))
const stockNote = computed(() => {
  const s = stock.value
  if (!s.days) return t('home.stock.emptyToday')
  if (!s.emptyFrom) return t('home.stock.full', { n: STOCK_DAYS })
  return t('home.stock.until', { until: fmtDay(addDays(s.emptyFrom, -1)), from: fmtDay(s.emptyFrom) })
})
// Warn when no new video has come in for 2 days.
const quietDays = computed(() => {
  const last = data.value?.lastContentAt
  if (!last) return 0
  const days = Math.floor((Date.now() - last) / 86_400_000)
  return days >= 2 ? days : 0
})

const tiles = computed(() => {
  const c = data.value?.counts
  return [
    { key: 'upcoming', value: c?.upcoming ?? 0, to: '/schedule?view=week', tone: 'accent' },
    { key: 'manual', value: c?.manual ?? 0, to: '/schedule?status=waiting&view=list', tone: c?.manual ? 'warn' : 'accent' },
    { key: 'failed', value: c?.failed ?? 0, to: '/schedule?status=failed&view=list', tone: c?.failed ? 'bad' : 'accent' },
    { key: 'stock', value: stock.value.days, to: '/schedule', tone: stock.value.days < 3 ? 'warn' : 'accent' },
  ]
})
const TILE_TONE: Record<string, string> = { accent: 'text-accent', warn: 'text-warn', bad: 'text-bad' }

const quota = computed(() => data.value?.youtubeQuota ?? null)
// Cloud plan limits next to what's used. CE plans have no limits and the API leaves this out.
type UsagePair = { used: number, limit: number } | null
interface PlanUsage { plan: string, periodEnd: number, postsMonth: UsagePair, postsDay: UsagePair, youtubeDay: UsagePair, brands: UsagePair, channels: UsagePair, storageMb: UsagePair }
const PLAN_ROWS = ['postsMonth', 'postsDay', 'youtubeDay', 'brands', 'channels', 'storageMb'] as const
const plan = computed(() => data.value?.plan ?? null)
const planRows = computed(() => PLAN_ROWS.flatMap((key) => {
  const v = plan.value?.[key]
  return v ? [{ key, ...v, pct: v.limit ? Math.min(100, Math.round(v.used / v.limit * 100)) : 100 }] : []
}))
const quotaPct = computed(() => quota.value ? Math.min(100, Math.round(quota.value.uploads / quota.value.limit * 100)) : 0)
const resetTime = computed(() => quota.value ? zonedParts(quota.value.resetAt, tz.value).time : '')

// 7-day calendar starting today.
const week = computed(() => Array.from({ length: 7 }, (_, i) => addDays(today.value, i)))
const byDay = computed(() => cardsByDay(items.value, tz.value, true, t('videos.untitled')))
const MAX_CARDS = 5

function attentionText(item: ScheduleItem) {
  if (item.status === 'awaiting_manual' && item.expiresAt) {
    const hours = Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 3_600_000))
    return t('home.attention.inbox', { hours })
  }
  return item.lastError || t(`status.${item.status}`)
}
const busy = ref('')
async function confirm(item: ScheduleItem) {
  busy.value = item.id
  try {
    await $fetch(`/api/targets/${item.id}/confirm` as string, { method: 'POST' })
    toast.show(t('targets.done.confirm'), 'ok')
    await Promise.all([refresh(), refreshSchedule()])
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <h1>{{ t('nav.home') }}</h1>

    <!-- "Setup awal" progress, shown until every required step is done. -->
    <NuxtLink
      v-if="onboarding && !onboarding.complete"
      to="/start"
      class="flex flex-wrap items-center gap-4 rounded-card border border-accent/40 bg-accent-soft p-4 hover:border-accent"
    >
      <Icon
        name="lucide:rocket"
        class="size-6 shrink-0 text-accent"
        aria-hidden="true"
      />
      <div class="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
        <p class="text-sm font-semibold">
          {{ t('onboarding.title') }} · {{ t('onboarding.progress', { done: onboarding.done, total: onboarding.total }) }}
        </p>
        <span class="h-1.5 overflow-hidden rounded-full bg-surface">
          <span
            class="block h-full rounded-full bg-accent"
            :style="{ width: `${Math.round(onboarding.done / onboarding.total * 100)}%` }"
          />
        </span>
      </div>
      <span class="text-sm font-semibold text-accent">{{ t('home.setup.continue') }} →</span>
    </NuxtLink>

    <!-- Paused brands, so nobody forgets to resume them. -->
    <NuxtLink
      v-for="b in data?.pausedBrands ?? []"
      :key="b.id"
      :to="`/brand/${b.id}`"
      class="flex flex-wrap items-center gap-3 rounded-card border border-warn/50 bg-warn-bg px-4 py-3 hover:border-warn"
    >
      <Icon
        name="lucide:circle-pause"
        class="size-5 shrink-0 text-warn"
        aria-hidden="true"
      />
      <p class="min-w-0 flex-[1_1_240px] text-sm">
        <span class="font-semibold">{{ t('brands.pause.homeTitle', { name: b.name }) }}</span>
        <span
          v-if="b.held"
          class="ml-1 text-muted"
        >{{ t('brands.pause.bannerBody', { n: b.held }) }}</span>
      </p>
      <span class="text-sm font-semibold text-warn">{{ t('brands.pause.open') }} →</span>
    </NuxtLink>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <NuxtLink
        v-for="tile in tiles"
        :key="tile.key"
        :to="tile.to"
        class="flex flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card hover:border-accent"
      >
        <span class="text-[13px] text-muted">{{ t(`home.tiles.${tile.key}`) }}</span>
        <span
          class="tech text-3xl leading-none font-semibold"
          :class="TILE_TONE[tile.tone]"
        >{{ tile.value }}</span>
      </NuxtLink>
    </div>

    <div class="grid gap-3 lg:grid-cols-2">
      <UiCard v-if="quota">
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-baseline gap-2 text-[13px]">
            <span class="font-semibold">{{ t('home.quota.title') }}</span>
            <span class="ml-auto text-muted">{{ t('home.quota.usage', { used: quota.uploads, limit: quota.limit, time: resetTime }) }}</span>
          </div>
          <div
            class="h-2 overflow-hidden rounded-full bg-box"
            role="meter"
            :aria-valuenow="quotaPct"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="t('home.quota.title')"
          >
            <span
              class="block h-full rounded-full"
              :class="quota.exhausted || quotaPct >= 80 ? 'bg-warn' : 'bg-accent'"
              :style="{ width: `${quotaPct}%` }"
            />
          </div>
          <p class="text-xs text-muted">
            {{ quota.exhausted ? t('home.quota.exhausted') : quota.uploads ? t('home.quota.note') : t('home.quota.none') }}
          </p>
        </div>
      </UiCard>

      <!-- Full width with the meters in columns, so it stays as short as the cards around it. -->
      <UiCard
        v-if="plan"
        class="lg:col-span-2"
      >
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-baseline gap-2 text-[13px]">
            <span class="font-semibold">{{ t('home.plan.title', { plan: t(`home.plan.names.${plan.plan}`) }) }}</span>
            <span
              v-if="plan.postsMonth"
              class="ml-auto text-muted"
            >{{ t('home.plan.periodEnd', { date: fmtDay(zonedParts(plan.periodEnd, tz).date) }) }}</span>
          </div>
          <div class="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="r in planRows"
              :key="r.key"
              class="flex flex-col gap-1"
            >
              <div class="flex items-baseline gap-2 text-xs">
                <NuxtLink
                  v-if="r.key === 'storageMb'"
                  to="/settings/storage"
                  class="text-accent hover:underline"
                >{{ t(`home.plan.${r.key}`) }} →</NuxtLink>
                <span v-else>{{ t(`home.plan.${r.key}`) }}</span>
                <span
                  class="tech ml-auto"
                  :class="r.used >= r.limit ? 'font-semibold text-warn' : 'text-muted'"
                  :title="r.used >= r.limit ? t('home.plan.full') : undefined"
                >{{ r.used }} / {{ r.limit }}{{ r.key === 'storageMb' ? ' MB' : '' }}</span>
              </div>
              <div
                class="h-1.5 overflow-hidden rounded-full bg-box"
                role="meter"
                :aria-valuenow="r.pct"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-label="t(`home.plan.${r.key}`)"
              >
                <span
                  class="block h-full rounded-full"
                  :class="r.pct >= 80 ? 'bg-warn' : 'bg-accent'"
                  :style="{ width: `${r.pct}%` }"
                />
              </div>
            </div>
          </div>
        </div>
      </UiCard>

      <UiCard :class="!quota && 'lg:col-span-2'">
        <div class="flex flex-col gap-2">
          <div class="flex items-baseline gap-2 text-[13px]">
            <span class="font-semibold">{{ t('home.stock.title') }}</span>
            <span class="ml-auto text-muted">{{ t('home.stock.span', { n: STOCK_DAYS }) }}</span>
          </div>
          <div class="flex gap-1">
            <span
              v-for="c in stock.cells"
              :key="c.date"
              class="h-6 flex-1 rounded-sm"
              :class="c.filled ? 'bg-accent' : 'border border-dashed border-line bg-box'"
              :title="`${fmtDay(c.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${c.filled ? t('home.stock.filled') : t('home.stock.empty')}`"
            />
          </div>
          <p class="text-xs text-muted">
            {{ stockNote }}
            <template v-if="quietDays">
              {{ t('home.stock.quiet', { n: quietDays }) }}
            </template>
            <NuxtLink
              to="/video/new"
              class="font-medium text-accent hover:underline"
            >{{ t('create.title') }}</NuxtLink>
          </p>
        </div>
      </UiCard>
    </div>

    <section
      v-if="data?.attention.length"
      class="flex flex-col overflow-hidden rounded-card border border-warn/50 bg-surface shadow-card"
      role="status"
    >
      <h2 class="bg-warn-bg px-4 py-2.5 text-sm font-semibold">
        {{ t('home.attention.title') }}
      </h2>
      <div
        v-for="item in data.attention"
        :key="item.id"
        class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line px-4 py-2.5"
      >
        <UiPlatformChip
          :platform="item.platform"
          compact
        />
        <div class="min-w-0 flex-[1_1_220px]">
          <p class="truncate text-sm font-medium">
            {{ item.title || t('videos.untitled') }}
          </p>
          <p
            class="truncate text-xs"
            :class="item.status === 'awaiting_manual' ? 'text-warn' : 'text-bad'"
          >
            <span
              v-if="item.channel"
              class="text-muted"
            >{{ item.channel.handle ? `@${item.channel.handle.replace(/^@/, '')}` : item.channel.displayName }} · </span>{{ attentionText(item) }}
          </p>
        </div>
        <UiButton
          size="sm"
          :to="`/video/${item.contentId}`"
        >
          {{ t('home.attention.open') }}
        </UiButton>
        <UiButton
          v-if="item.status === 'awaiting_manual'"
          size="sm"
          variant="primary"
          :loading="busy === item.id"
          @click="confirm(item)"
        >
          {{ t('targets.confirm') }}
        </UiButton>
      </div>
    </section>

    <section class="flex flex-col gap-2">
      <div class="flex items-baseline gap-2">
        <h2 class="text-sm font-semibold">
          {{ t('home.week') }}
        </h2>
        <NuxtLink
          to="/schedule"
          class="ml-auto text-[13px] text-accent hover:underline"
        >{{ t('home.openSchedule') }}</NuxtLink>
      </div>
      <div class="relative overflow-x-auto rounded-card border border-line bg-surface shadow-card">
        <div class="grid min-w-[840px] grid-cols-7">
          <section
            v-for="(d, i) in week"
            :key="d"
            class="flex min-h-44 flex-col gap-1 p-1.5"
            :class="i < 6 && 'border-r border-r-line/60'"
            :aria-label="fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' })"
          >
            <span
              class="px-1 pb-1 text-xs font-semibold"
              :class="d === today ? 'text-accent' : 'text-muted'"
            >{{ d === today ? t('home.today') : fmtDay(d, { weekday: 'short', day: 'numeric' }) }}</span>
            <ScheduleCard
              v-for="c in byDay[d]?.slice(0, MAX_CARDS) ?? []"
              :key="c.key"
              :card="c"
              :tz="tz"
              show-time
            />
            <NuxtLink
              v-if="(byDay[d]?.length ?? 0) > MAX_CARDS"
              to="/schedule?view=week"
              class="px-1.5 text-[11px] font-medium text-accent hover:underline"
            >
              {{ t('schedule.more', { n: byDay[d]!.length - MAX_CARDS }) }}
            </NuxtLink>
          </section>
        </div>
      </div>
      <p
        v-if="!items.length"
        class="text-sm text-muted"
      >
        {{ t('home.emptyWeek') }}
        <NuxtLink
          to="/video/new"
          class="font-medium text-accent hover:underline"
        >{{ t('create.title') }}</NuxtLink>
      </p>
    </section>
  </div>
</template>
