<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Recent videos with per-account status, filtered by brand, status, and a search on title or caption.
const { t } = useI18n()
useHead({ title: t('nav.videos') })
const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const brandFilter = ref('')
const statusFilter = ref('')
const search = ref('')
// The query follows the search box 300 ms after typing stops, so each keystroke doesn't fire a request.
const q = ref('')
let typing: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => {
  clearTimeout(typing)
  typing = setTimeout(() => {
    q.value = v.trim()
  }, 300)
})
const { data } = await useFetch<{ contents: ContentView[] }>('/api/contents', { query: { brand: brandFilter, status: statusFilter, q } })
const list = computed(() => data.value?.contents ?? [])
const filtered = computed(() => !!(brandFilter.value || statusFilter.value || q.value))
const statusOptions = computed(() => [
  { value: '', label: t('videos.allStatuses') },
  ...(['draft', 'scheduled', 'published', 'failed', 'cancelled'] as const).map(s => ({ value: s, label: t(`videos.statusFilter.${s}`) })),
])
const layout = useContentLayout()
const showFilters = ref(false)
const activeFilters = computed(() => Number(!!statusFilter.value) + Number(!!brandFilter.value))
const brandOptions = computed(() => [{ value: '', label: t('videos.allBrands') }, ...(brandData.value?.brands ?? []).map(b => ({ value: b.id, label: b.name }))])
</script>

<template>
  <div class="flex flex-col gap-5">
    <h1>{{ t('nav.videos') }}</h1>
    <!-- One toolbar: search on the left, filters next to it, layout toggle at the far end. On phones the filters
         fold behind a Filter button so search keeps the full width. -->
    <div class="flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <UiInput
          v-model="search"
          type="search"
          class="min-w-0 flex-1 sm:max-w-80"
          :placeholder="t('videos.search')"
          :aria-label="t('videos.search')"
        />
        <div class="hidden w-40 sm:block">
          <UiSelect
            v-model="statusFilter"
            :options="statusOptions"
            :aria-label="t('videos.filterStatus')"
          />
        </div>
        <div class="hidden w-44 sm:block">
          <UiSelect
            v-model="brandFilter"
            :options="brandOptions"
            :aria-label="t('videos.filterBrand')"
          />
        </div>
        <UiButton
          class="sm:hidden"
          icon="lucide:sliders-horizontal"
          :aria-expanded="showFilters"
          @click="showFilters = !showFilters"
        >
          {{ t('videos.filter') }}<span
            v-if="activeFilters"
            class="ml-1 rounded-full bg-accent-soft px-1.5 text-xs text-accent"
          >{{ activeFilters }}</span>
        </UiButton>
        <ContentLayoutToggle class="ml-auto shrink-0" />
      </div>
      <div
        v-if="showFilters"
        class="grid grid-cols-2 gap-2 sm:hidden"
      >
        <UiSelect
          v-model="statusFilter"
          :options="statusOptions"
          :aria-label="t('videos.filterStatus')"
        />
        <UiSelect
          v-model="brandFilter"
          :options="brandOptions"
          :aria-label="t('videos.filterBrand')"
        />
      </div>
    </div>

    <ContentList
      v-if="list.length && layout === 'grid'"
      :contents="list"
      layout="grid"
    />
    <UiCard
      v-else
      :padded="false"
    >
      <UiEmpty
        v-if="!list.length && filtered"
        illustration="video"
        :title="t('videos.noMatch')"
        :description="t('videos.noMatchBody')"
      />
      <UiEmpty
        v-else-if="!list.length"
        illustration="video"
        :title="t('home.emptyTitle')"
        :description="t('home.emptyBody')"
      >
        <UiButton
          to="/video/new"
          variant="primary"
          icon="lucide:upload"
        >
          {{ t('create.title') }}
        </UiButton>
      </UiEmpty>
      <ContentList
        v-else
        :contents="list"
      />
    </UiCard>
  </div>
</template>
