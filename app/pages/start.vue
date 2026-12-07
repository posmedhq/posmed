<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// "Setup awal" for new users: progress, then ordered steps ticked off from real data. Each step
// opens an existing page to fill it in. The next unfinished step is highlighted with the primary button.
definePageMeta({ narrow: true })
const { t } = useI18n()
useHead({ title: t('onboarding.title') })

type StepKey = 'storage' | 'apps' | 'accounts' | 'brand' | 'video' | 'apiKey'
interface Step { key: StepKey, done: boolean, optional?: boolean, count?: number, pending?: boolean }
const { data } = await useFetch<{ steps: Step[], done: number, total: number, complete: boolean }>('/api/onboarding')

const LINKS: Record<StepKey, { to: string, icon: string }> = {
  storage: { to: '/settings/storage', icon: 'lucide:database' },
  apps: { to: '/settings/platforms', icon: 'lucide:key-round' },
  accounts: { to: '/accounts', icon: 'lucide:at-sign' },
  brand: { to: '/brand', icon: 'lucide:layers' },
  video: { to: '/video/new', icon: 'lucide:upload' },
  apiKey: { to: '/settings/api', icon: 'lucide:code' },
}
// First unfinished required step, for the primary button.
const next = computed(() => data.value?.steps.find(s => !s.done && !s.optional)?.key ?? null)
const pct = computed(() => data.value ? Math.round(data.value.done / data.value.total * 100) : 0)
</script>

<template>
  <div
    v-if="data"
    class="mx-auto flex w-full max-w-3xl flex-col gap-5"
  >
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="mr-auto">
        {{ t('onboarding.title') }}
      </h1>
      <NuxtLink
        to="/"
        class="text-[13px] font-medium text-accent hover:underline"
      >{{ data.complete ? t('onboarding.toHome') : t('onboarding.skip') }}</NuxtLink>
    </div>

    <UiCard>
      <div class="flex flex-col gap-2">
        <div class="flex items-baseline justify-between gap-2">
          <p class="text-sm font-semibold">
            {{ data.complete ? t('onboarding.completeTitle') : t('onboarding.progress', { done: data.done, total: data.total }) }}
          </p>
          <span class="tech text-xs text-muted">{{ pct }}%</span>
        </div>
        <div
          class="h-2 overflow-hidden rounded-full bg-box"
          role="progressbar"
          :aria-valuenow="pct"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('onboarding.title')"
        >
          <span
            class="block h-full rounded-full bg-accent transition-[width]"
            :style="{ width: `${pct}%` }"
          />
        </div>
        <p class="text-xs text-muted">
          {{ data.complete ? t('onboarding.completeBody') : t('onboarding.intro') }}
        </p>
      </div>
    </UiCard>

    <ol class="flex flex-col gap-3">
      <li
        v-for="(s, i) in data.steps"
        :key="s.key"
        class="flex flex-wrap items-center gap-4 rounded-card border bg-surface p-4 shadow-card"
        :class="s.key === next ? 'border-accent' : 'border-line'"
      >
        <span
          class="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          :class="s.done ? 'bg-ok text-white' : s.key === next ? 'bg-accent text-accent-fg' : 'bg-box text-muted'"
          aria-hidden="true"
        >
          <Icon
            v-if="s.done"
            name="lucide:check"
            class="size-5"
          />
          <template v-else>{{ i + 1 }}</template>
        </span>
        <div class="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
          <p class="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {{ t(`onboarding.steps.${s.key}.title`) }}
            <span
              v-if="s.optional"
              class="rounded-full bg-box px-2 py-0.5 text-[11px] font-medium text-muted"
            >{{ t('common.optional') }}</span>
            <span
              v-if="s.done"
              class="sr-only"
            >{{ t('onboarding.doneLabel') }}</span>
          </p>
          <p class="text-[13px] text-muted">
            {{ s.done && s.count ? t(`onboarding.steps.${s.key}.doneCount`, { n: s.count }) : s.pending ? t(`onboarding.steps.${s.key}.pending`) : t(`onboarding.steps.${s.key}.body`) }}
          </p>
        </div>
        <UiButton
          size="sm"
          :to="LINKS[s.key].to"
          :icon="LINKS[s.key].icon"
          :variant="s.key === next ? 'primary' : undefined"
        >
          {{ s.done ? t('onboarding.open') : t(`onboarding.steps.${s.key}.action`) }}
        </UiButton>
      </li>
    </ol>
  </div>
</template>
