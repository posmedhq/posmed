<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Calendar subscriptions (iCal) in Pengaturan › Notifikasi. Each team member can create their own feeds, for all
// brands or one. The tokenized URL is shown only once, and anyone holding it can read the schedule.
const { t, locale } = useI18n()
const { parse } = useApiError()
const toast = useToast()
const { workspace } = useAuth()

interface FeedView { id: string, name: string, brandId: string | null, brandName: string | null, createdBy: string | null, mine: boolean, lastFetchedAt: number | null, createdAt: number }
const { data, refresh } = await useFetch<{ feeds: FeedView[] }>('/api/calendar-feeds')
const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const brandOptions = computed(() => [{ value: '', label: t('apiKeys.allBrands') }, ...(brandData.value?.brands ?? []).map(b => ({ value: b.id, label: b.name }))])

const name = ref('')
const brandId = ref('')
const fields = ref<Record<string, string>>({})
const creating = ref(false)
const created = ref<{ url: string, name: string } | null>(null)
// Same flow as API keys: the form lives in a modal, the URL is shown there once and is dropped when it closes.
const createOpen = ref(false)
watch(createOpen, (open) => {
  if (!open) created.value = null
})
function openCreate() {
  name.value = ''
  brandId.value = ''
  fields.value = {}
  created.value = null
  createOpen.value = true
}

async function create() {
  fields.value = {}
  creating.value = true
  try {
    const res = await $fetch<{ url: string }>('/api/calendar-feeds' as string, { method: 'POST', body: { name: name.value, brandId: brandId.value } })
    created.value = { url: res.url, name: name.value }
    name.value = ''
    await refresh()
  }
  catch (err) {
    const e = parse(err)
    fields.value = e.fields
    if (!Object.keys(e.fields).length) toast.show(e.message, 'bad')
  }
  finally {
    creating.value = false
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.show(t('calendarFeeds.copied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

const revoking = ref<FeedView | null>(null)
const revokeOpen = computed({
  get: () => !!revoking.value,
  set: (v) => {
    if (!v) revoking.value = null
  },
})
async function revoke() {
  if (!revoking.value) return
  try {
    await $fetch(`/api/calendar-feeds/${revoking.value.id}` as string, { method: 'DELETE' })
    toast.show(t('calendarFeeds.revoked', { name: revoking.value.name }), 'ok')
    revoking.value = null
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}
const canRevoke = (f: FeedView) => f.mine || workspace.value?.role === 'owner'
const when = (ms: number | null) => ms ? relativeTime(ms, locale.value) : t('calendarFeeds.neverFetched')
// Google Calendar can subscribe straight from this link, no copying the URL.
const googleLink = (url: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url.replace(/^https?:/, 'webcal:'))}`
</script>

<template>
  <AppSettingsPanel
    id="kalender"
    :title="t('calendarFeeds.title')"
    :sub="t('calendarFeeds.sub')"
    workspace-scope
  >
    <template #actions>
      <UiButton
        variant="primary"
        icon="lucide:calendar-plus"
        @click="openCreate"
      >
        {{ t('calendarFeeds.create') }}
      </UiButton>
    </template>
    <p class="text-[13px] text-muted">
      {{ t('calendarFeeds.intro') }}
    </p>

    <ul
      v-if="data?.feeds.length"
      class="divide-y divide-line rounded-control border border-line"
    >
      <li
        v-for="f in data.feeds"
        :key="f.id"
        class="flex flex-wrap items-center gap-3 px-3 py-2.5"
      >
        <Icon
          name="lucide:calendar"
          class="size-4 text-muted"
          aria-hidden="true"
        />
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-sm font-medium">{{ f.name }}</span>
          <span class="truncate text-xs text-muted">{{ f.brandName ?? t('apiKeys.allBrands') }} · {{ f.createdBy ?? '' }} · {{ t('calendarFeeds.lastFetched', { when: when(f.lastFetchedAt) }) }}</span>
        </span>
        <UiButton
          v-if="canRevoke(f)"
          size="sm"
          variant="ghost"
          icon="lucide:trash-2"
          @click="revoking = f"
        >
          {{ t('apiKeys.revoke') }}
        </UiButton>
      </li>
    </ul>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('calendarFeeds.empty') }}
    </p>

    <UiModal
      v-model:open="createOpen"
      :title="t('calendarFeeds.create')"
    >
      <div
        v-if="created"
        class="flex flex-col gap-3"
      >
        <p class="text-[13px] font-medium">
          {{ t('calendarFeeds.createdNote', { name: created.name }) }}
        </p>
        <div class="flex gap-2">
          <UiInput
            :model-value="created.url"
            readonly
            class="tech text-xs"
            :aria-label="t('calendarFeeds.url')"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UiButton
            icon="lucide:copy"
            @click="copy(created.url)"
          >
            {{ t('members.copy') }}
          </UiButton>
        </div>
        <a
          :href="googleLink(created.url)"
          target="_blank"
          rel="noopener"
          class="inline-flex h-9 items-center gap-2 self-start rounded-control border border-line bg-surface px-3 text-sm font-medium hover:bg-box"
        >
          <Icon
            name="lucide:calendar"
            class="size-4"
            aria-hidden="true"
          />
          {{ t('calendarFeeds.addGoogle') }}
        </a>
        <p class="text-xs text-muted">
          {{ t('calendarFeeds.howTo') }}
        </p>
      </div>
      <form
        v-else
        id="calendar-feed-form"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="create"
      >
        <UiField
          :label="t('calendarFeeds.name')"
          :error="fields.name"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="name"
              maxlength="60"
              :placeholder="t('calendarFeeds.namePlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField :label="t('calendarFeeds.scope')">
          <template #default="{ id }">
            <UiSelect
              :id="id"
              v-model="brandId"
              :options="brandOptions"
            />
          </template>
        </UiField>
      </form>
      <template #footer>
        <UiButton
          v-if="created"
          variant="primary"
          @click="createOpen = false"
        >
          {{ t('common.done') }}
        </UiButton>
        <template v-else>
          <UiButton @click="createOpen = false">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton
            type="submit"
            form="calendar-feed-form"
            variant="primary"
            icon="lucide:calendar-plus"
            :loading="creating"
          >
            {{ t('calendarFeeds.create') }}
          </UiButton>
        </template>
      </template>
    </UiModal>

    <UiModal
      v-model:open="revokeOpen"
      :title="t('calendarFeeds.revokeTitle', { name: revoking?.name ?? '' })"
    >
      {{ t('calendarFeeds.revokeBody') }}
      <template #footer>
        <UiButton @click="revoking = null">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          @click="revoke"
        >
          {{ t('apiKeys.revoke') }}
        </UiButton>
      </template>
    </UiModal>
  </AppSettingsPanel>
</template>
