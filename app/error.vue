<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const { t } = useI18n()

// Each status group has its own icon, color, text, and button. Unknown statuses fall into
// 'client' (4xx) or 'server' (5xx and everything else).
type Kind = 'notFound' | 'unauthorized' | 'forbidden' | 'maintenance' | 'client' | 'server'
const VARIANTS: Record<Kind, { icon: string, tone: string }> = {
  notFound: { icon: 'lucide:search-x', tone: 'bg-accent-soft text-accent' },
  unauthorized: { icon: 'lucide:lock', tone: 'bg-warn-bg text-warn' },
  forbidden: { icon: 'lucide:shield-x', tone: 'bg-warn-bg text-warn' },
  maintenance: { icon: 'lucide:wrench', tone: 'bg-warn-bg text-warn' },
  client: { icon: 'lucide:circle-alert', tone: 'bg-warn-bg text-warn' },
  server: { icon: 'lucide:server-crash', tone: 'bg-bad-bg text-bad' },
}

const status = computed(() => props.error.statusCode || 500)
const kind = computed<Kind>(() => {
  const s = status.value
  if (s === 404) return 'notFound'
  if (s === 401) return 'unauthorized'
  if (s === 403) return 'forbidden'
  if (s === 503) return 'maintenance'
  return s >= 400 && s < 500 ? 'client' : 'server'
})
const variant = computed(() => VARIANTS[kind.value])
// Technical message only for server errors, and only when it differs from the default status text.
const detail = computed(() => {
  if (kind.value !== 'server') return null
  const msg = props.error.message?.trim()
  return msg && msg !== props.error.statusMessage ? msg : null
})

useHead({ title: () => `${status.value} · Posmed` })

const canGoBack = ref(false)
onMounted(() => {
  canGoBack.value = window.history.length > 1
})

function home() {
  clearError({ redirect: '/' })
}
function login() {
  clearError({ redirect: '/login' })
}
function back() {
  clearError().then(() => window.history.back())
}
function reload() {
  window.location.reload()
}
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-bg text-fg">
    <header class="flex h-16 items-center px-4 sm:px-6">
      <NuxtLink
        to="/"
        class="rounded-control"
        @click.prevent="home"
      >
        <AppLogo />
      </NuxtLink>
    </header>

    <main class="flex flex-1 items-center justify-center px-4 pb-16">
      <div class="relative flex w-full max-w-md flex-col items-center text-center">
        <p
          class="tech pointer-events-none absolute -top-14 text-[120px] leading-none font-bold text-line select-none sm:text-[150px]"
          aria-hidden="true"
        >
          {{ status }}
        </p>

        <span
          class="relative mb-5 inline-flex size-14 items-center justify-center rounded-2xl shadow-[var(--shadow)]"
          :class="variant.tone"
        >
          <Icon
            :name="variant.icon"
            class="size-7"
            aria-hidden="true"
          />
        </span>

        <p class="tech relative mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
          {{ t('errors.code', { code: status }) }}
        </p>
        <h1 class="relative text-xl font-bold sm:text-2xl">
          {{ t(`errors.${kind}.title`) }}
        </h1>
        <p class="relative mt-2 max-w-sm text-sm text-muted">
          {{ t(`errors.${kind}.body`) }}
        </p>

        <div class="relative mt-6 flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-center">
          <template v-if="kind === 'unauthorized'">
            <UiButton
              variant="primary"
              icon="lucide:log-in"
              @click="login"
            >
              {{ t('errors.login') }}
            </UiButton>
          </template>
          <template v-else-if="kind === 'server' || kind === 'maintenance'">
            <UiButton
              variant="secondary"
              icon="lucide:house"
              @click="home"
            >
              {{ t('errors.backHome') }}
            </UiButton>
            <UiButton
              variant="primary"
              icon="lucide:rotate-cw"
              @click="reload"
            >
              {{ t('errors.reload') }}
            </UiButton>
          </template>
          <template v-else>
            <UiButton
              v-if="canGoBack"
              variant="secondary"
              icon="lucide:arrow-left"
              @click="back"
            >
              {{ t('errors.back') }}
            </UiButton>
            <UiButton
              variant="primary"
              icon="lucide:house"
              @click="home"
            >
              {{ t('errors.backHome') }}
            </UiButton>
          </template>
        </div>

        <details
          v-if="detail"
          class="relative mt-8 w-full rounded-control border border-line bg-surface text-left text-[13px]"
        >
          <summary class="cursor-pointer px-3 py-2 font-semibold text-muted select-none">
            {{ t('errors.detail') }}
          </summary>
          <p class="tech border-t border-line2 px-3 py-2 break-words">
            {{ detail }}
          </p>
        </details>
      </div>
    </main>
  </div>
</template>
