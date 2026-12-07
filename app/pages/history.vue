<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// System history: events from the ingest API, the worker, platforms, and notification delivery, newest first.
const { t, te, locale } = useI18n()
useHead({ title: t('nav.history') })

interface LogItem { id: string, source: 'api' | 'worker' | 'platform' | 'notification' | 'auth', level: 'info' | 'warn' | 'error', code: string, data: Record<string, unknown>, refType: string | null, refId: string | null, createdAt: number }

const source = ref('')
const level = ref('')
const q = ref('')
// Search is sent once typing pauses for a moment.
const qDebounced = ref('')
let qTimer: ReturnType<typeof setTimeout> | undefined
watch(q, (v) => {
  clearTimeout(qTimer)
  qTimer = setTimeout(() => qDebounced.value = v.trim(), 300)
})
const sourceOptions = computed(() => [{ value: '', label: t('logs.allSources') }, ...(['api', 'worker', 'platform', 'notification'] as const).map(s => ({ value: s, label: t(`logs.sources.${s}`) }))])
const levelOptions = computed(() => [{ value: '', label: t('logs.allLevels') }, ...(['info', 'warn', 'error'] as const).map(l => ({ value: l, label: l }))])

const query = computed(() => ({ source: source.value || undefined, level: level.value || undefined, q: qDebounced.value || undefined }))
const { data } = await useFetch<{ items: LogItem[], nextCursor: string | null }>('/api/logs', { query })
const extra = ref<LogItem[]>([])
const cursor = ref<string | null>(null)
watch(data, () => {
  extra.value = []
  cursor.value = data.value?.nextCursor ?? null
}, { immediate: true })
const items = computed(() => [...(data.value?.items ?? []), ...extra.value])
const loadingMore = ref(false)
async function more() {
  if (!cursor.value) return
  loadingMore.value = true
  try {
    const res = await $fetch<{ items: LogItem[], nextCursor: string | null }>('/api/logs', { query: { ...query.value, before: cursor.value } })
    extra.value.push(...res.items)
    cursor.value = res.nextCursor
  }
  finally {
    loadingMore.value = false
  }
}

const when = (ms: number) => new Intl.DateTimeFormat(locale.value, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(ms)
const LEVEL_CLASS = { info: 'text-ok', warn: 'text-warn', error: 'text-bad' } as const

function sourceLabel(l: LogItem) {
  const base = t(`logs.sources.${l.source}`)
  return l.source === 'platform' && typeof l.data.platform === 'string' ? `${base} · ${t(`platform.${l.data.platform}`)}` : base
}

// Messages are built from the code and data. Codes without a translation are shown as is.
function message(l: LogItem) {
  const key = `logs.codes.${l.code}`
  if (!te(key)) return l.code
  const d = l.data
  const params: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(d)) params[k] = v === null || v === undefined ? '–' : typeof v === 'object' ? JSON.stringify(v) : (v as string | number)
  // Times in the data (publish time, quota reset, reschedule) are shown as a date and time.
  for (const k of ['publishAt', 'resetAt', 'runAt']) {
    if (typeof d[k] === 'number') params[k] = new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d[k] as number)
  }
  if (typeof d.platform === 'string') params.platform = t(`platform.${d.platform}`)
  if (typeof d.event === 'string') params.event = t(`notifications.events.${d.event}`)
  if (!d.title) params.title = t('videos.untitled')
  // File log lines: size in MB or KB, the kind and the reason in words, a missing name as "untitled".
  if (typeof d.size === 'number') params.size = d.size >= 1024 * 1024 ? `${(d.size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(d.size / 1024)} KB`
  if (typeof d.kind === 'string') params.kind = t(`logs.fileKinds.${d.kind}`)
  else params.kind = ''
  if (typeof d.reason === 'string') params.reason = t(`logs.fileReasons.${d.reason}`)
  if (l.code.startsWith('file_') && !d.filename) params.filename = t('videos.untitled')
  return t(key, params)
}

function ref_(l: LogItem): { label: string, to: string | null } | null {
  if (!l.refType || !l.refId) return null
  const short = `#${l.refId.slice(-6).toLowerCase()}`
  const label = `${t(`logs.refs.${l.refType}`)} ${short}`
  if (l.refType === 'content') return { label, to: `/video/${l.refId}` }
  if (l.refType === 'target') return { label, to: typeof l.data.contentId === 'string' ? `/video/${l.data.contentId}` : null }
  if (l.refType === 'notification') return { label, to: '/notifications' }
  if (l.refType === 'api_key') return { label: typeof l.data.prefix === 'string' ? `${l.data.prefix}…` : label, to: '/settings/api' }
  return { label, to: null }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>{{ t('nav.history') }}</h1>
      <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <div class="min-w-36 flex-1 sm:w-44 sm:flex-none">
          <UiSelect
            v-model="source"
            :options="sourceOptions"
            :aria-label="t('logs.filterSource')"
          />
        </div>
        <div class="min-w-32 flex-1 sm:w-36 sm:flex-none">
          <UiSelect
            v-model="level"
            :options="levelOptions"
            :aria-label="t('logs.filterLevel')"
          />
        </div>
        <div class="w-full sm:w-56">
          <UiInput
            v-model="q"
            type="search"
            :placeholder="t('logs.search')"
            :aria-label="t('logs.search')"
          />
        </div>
      </div>
    </div>

    <UiCard :padded="false">
      <UiEmpty
        v-if="!items.length"
        illustration="history"
        :title="t('logs.empty')"
        :description="t('logs.emptyBody')"
      />
      <div
        v-else
        class="relative overflow-x-auto"
      >
        <table class="w-full min-w-[820px] text-left text-[13px]">
          <thead class="border-b border-line text-xs text-muted">
            <tr>
              <th class="px-4 py-2.5 font-semibold">
                {{ t('logs.cols.time') }}
              </th>
              <th class="px-4 py-2.5 font-semibold">
                {{ t('logs.cols.source') }}
              </th>
              <th class="px-4 py-2.5 font-semibold">
                {{ t('logs.cols.level') }}
              </th>
              <th class="px-4 py-2.5 font-semibold">
                {{ t('logs.cols.message') }}
              </th>
              <th class="px-4 py-2.5 font-semibold">
                {{ t('logs.cols.ref') }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="l in items"
              :key="l.id"
              class="align-top"
            >
              <td class="tech px-4 py-2.5 whitespace-nowrap text-muted">
                {{ when(l.createdAt) }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap">
                {{ sourceLabel(l) }}
              </td>
              <td
                class="tech px-4 py-2.5"
                :class="LEVEL_CLASS[l.level]"
              >
                {{ l.level }}
              </td>
              <td class="px-4 py-2.5 break-words">
                {{ message(l) }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap">
                <template v-if="ref_(l)">
                  <NuxtLink
                    v-if="ref_(l)!.to"
                    :to="ref_(l)!.to!"
                    class="tech text-accent hover:underline"
                  >{{ ref_(l)!.label }}</NuxtLink>
                  <span
                    v-else
                    class="tech text-muted"
                  >{{ ref_(l)!.label }}</span>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
        <div
          v-if="cursor"
          class="flex justify-center border-t border-line p-3"
        >
          <UiButton
            size="sm"
            :loading="loadingMore"
            @click="more"
          >
            {{ t('notifications.loadMore') }}
          </UiButton>
        </div>
      </div>
    </UiCard>
    <p class="text-xs text-muted">
      {{ t('logs.footnote') }}
    </p>
  </div>
</template>
