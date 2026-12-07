<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// All notifications by day, with filters for type, brand, and unread only. Kept for 90 days.
const { t, locale } = useI18n()
useHead({ title: t('nav.notifications') })
const { markRead: markReadShared } = useNotifications()
const toast = useToast()
const { parse } = useApiError()

const eventFilter = ref('')
const brandFilter = ref('')
const unreadOnly = ref(false)
const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const eventOptions = computed(() => [{ value: '', label: t('notifications.allEvents') }, ...NOTIFICATION_EVENTS.map(e => ({ value: e, label: t(`notifications.events.${e}`) }))])
const brandOptions = computed(() => [{ value: '', label: t('videos.allBrands') }, ...(brandData.value?.brands ?? []).map(b => ({ value: b.id, label: b.name }))])

const query = computed(() => ({ event: eventFilter.value || undefined, brand: brandFilter.value || undefined, unread: unreadOnly.value ? '1' : undefined, limit: 50 }))
const { data, refresh } = await useFetch<{ items: NotificationItem[], unread: number, nextCursor: string | null }>('/api/notifications', { query })
const extra = ref<NotificationItem[]>([])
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
    const res = await $fetch<{ items: NotificationItem[], nextCursor: string | null }>('/api/notifications', { query: { ...query.value, before: cursor.value } })
    extra.value.push(...res.items)
    cursor.value = res.nextCursor
  }
  finally {
    loadingMore.value = false
  }
}

// Grouped by day in the browser's time zone.
const groups = computed(() => {
  const out: { key: string, label: string, items: NotificationItem[] }[] = []
  const today = new Date().toDateString()
  const yesterday = new Date(Date.now() - 86_400_000).toDateString()
  const fmt = new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' })
  for (const n of items.value) {
    const key = new Date(n.createdAt).toDateString()
    let group = out.at(-1)
    if (group?.key !== key) {
      const date = fmt.format(n.createdAt)
      const label = key === today ? `${t('notifications.today')} · ${date}` : key === yesterday ? `${t('notifications.yesterday')} · ${date}` : date
      group = { key, label, items: [] }
      out.push(group)
    }
    group.items.push(n)
  }
  return out
})
const time = (ms: number) => new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)

async function markAll() {
  try {
    await markReadShared()
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}
async function onOpen(n: NotificationItem) {
  if (!n.read) await markReadShared([n.id]).catch(() => {})
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>{{ t('nav.notifications') }}</h1>
      <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <div class="min-w-40 flex-1 sm:w-48 sm:flex-none">
          <UiSelect
            v-model="eventFilter"
            :options="eventOptions"
            :aria-label="t('notifications.filterEvent')"
          />
        </div>
        <div class="min-w-40 flex-1 sm:w-44 sm:flex-none">
          <UiSelect
            v-model="brandFilter"
            :options="brandOptions"
            :aria-label="t('videos.filterBrand')"
          />
        </div>
        <UiCheckbox
          v-model="unreadOnly"
          :label="t('notifications.unreadOnly')"
          class="px-1"
        />
        <UiButton
          icon="lucide:check-check"
          :disabled="!data?.unread"
          @click="markAll"
        >
          {{ t('notifications.markAll') }}
        </UiButton>
      </div>
    </div>

    <UiCard :padded="false">
      <UiEmpty
        v-if="!items.length"
        illustration="notifications"
        :title="t('notifications.empty')"
        :description="t('notifications.emptyBody')"
      />
      <div
        v-else
        class="overflow-hidden rounded-card"
      >
        <section
          v-for="g in groups"
          :key="g.key"
        >
          <h2 class="border-b border-line bg-box/50 px-4 py-2 text-xs font-semibold text-muted">
            {{ g.label }}
          </h2>
          <div class="divide-y divide-line border-b border-line">
            <AppNotificationItem
              v-for="n in g.items"
              :key="n.id"
              :n="n"
              :time="time(n.createdAt)"
              @open="onOpen"
            />
          </div>
        </section>
        <div
          v-if="cursor"
          class="flex justify-center p-3"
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

    <i18n-t
      keypath="notifications.footnote"
      tag="p"
      class="text-xs text-muted"
    >
      <template #settings>
        <NuxtLink
          to="/settings/notifications"
          class="font-medium text-accent hover:underline"
        >{{ t('notifications.settingsLink') }}</NuxtLink>
      </template>
    </i18n-t>
  </div>
</template>
