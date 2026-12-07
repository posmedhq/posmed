<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Brand list. Post count columns (this month, scheduled, next) come later.
const { t } = useI18n()
useHead({ title: t('nav.brands') })
const [{ data, refresh }, { data: accounts }] = await Promise.all([
  useFetch<{ brands: BrandView[] }>('/api/brands'),
  useFetch<{ channels: ChannelView[] }>('/api/channels'),
])
const list = computed(() => data.value?.brands ?? [])
const channels = computed(() => accounts.value?.channels ?? [])
const formOpen = ref(false)

async function onSaved(brand: BrandView) {
  await refresh()
  await navigateTo(`/brand/${brand.id}`)
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>{{ t('nav.brands') }}</h1>
      <UiButton
        v-if="channels.length"
        variant="primary"
        icon="lucide:plus"
        @click="formOpen = true"
      >
        {{ t('brands.new') }}
      </UiButton>
    </div>

    <UiCard :padded="false">
      <UiEmpty
        v-if="!list.length"
        illustration="brands"
        :title="t('brands.emptyTitle')"
        :description="t('brands.emptyBody')"
      >
        <UiButton
          v-if="channels.length"
          variant="primary"
          icon="lucide:plus"
          @click="formOpen = true"
        >
          {{ t('brands.new') }}
        </UiButton>
        <UiButton
          v-else
          to="/accounts"
          icon="lucide:at-sign"
        >
          {{ t('brands.connectFirst') }}
        </UiButton>
      </UiEmpty>
      <ul
        v-else
        class="divide-y divide-line overflow-hidden rounded-card"
      >
        <li
          v-for="b in list"
          :key="b.id"
        >
          <NuxtLink
            :to="`/brand/${b.id}`"
            class="flex flex-wrap items-center gap-3 bg-surface p-4 transition-colors hover:bg-accent-soft"
          >
            <UiAvatar
              :name="b.name"
              :src="b.logoUrl ?? undefined"
              size="lg"
            />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="flex items-center gap-2">
                <span class="truncate text-sm font-semibold">{{ b.name }}</span>
                <UiBadge
                  v-if="b.pausedAt"
                  tone="warn"
                >{{ t('brands.pause.badge') }}</UiBadge>
              </span>
              <span class="truncate text-xs text-muted">{{ b.timezone }} · {{ t('brands.accountCount', b.channels.length) }}</span>
            </span>
            <span class="flex flex-wrap gap-1.5">
              <UiPlatformChip
                v-for="c in b.channels"
                :key="c.id"
                :platform="c.platform"
                :label="c.defaultTime"
              />
              <UiBadge
                v-if="!b.channels.length"
                tone="warn"
              >
                {{ t('brands.noAccounts') }}
              </UiBadge>
            </span>
            <Icon
              name="lucide:chevron-right"
              class="size-4 text-muted"
              aria-hidden="true"
            />
          </NuxtLink>
        </li>
      </ul>
    </UiCard>

    <BrandForm
      v-model:open="formOpen"
      :channels="channels"
      @saved="onSaved"
    />
  </div>
</template>
