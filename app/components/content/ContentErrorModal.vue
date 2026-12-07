<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Error details for one target: last code and message, then the attempt history from system History with the raw
// platform responses. The copy button bundles it all as text to attach when asking for help.
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ target: TargetView, timezone: string }>()
const { t, locale } = useI18n()
const toast = useToast()

interface LogRow { id: string, level: 'info' | 'warn' | 'error', code: string, createdAt: number, attempt: number | null, errorCode: string | null, error: string | null, detail: string | null }
const { data, pending, execute } = useLazyFetch<{ logs: LogRow[] }>(() => `/api/targets/${props.target.id}/logs`, { server: false, immediate: false, default: () => ({ logs: [] }) })
watch(open, (on) => {
  if (on) execute()
})

const LEVEL_TONE = { info: 'text-muted', warn: 'text-warn', error: 'text-bad' } as const
// Raw responses are pretty-printed when they're JSON, otherwise shown as is.
function pretty(raw: string | null) {
  if (!raw) return ''
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  }
  catch {
    return raw
  }
}
const when = (ms: number) => formatWhen(ms, props.timezone, locale.value)

const { version, edition } = useRuntimeConfig().public

async function copyAll() {
  const lines = [
    `Posmed ${version} (${edition})`,
    `${t(`platform.${props.target.platform}`)} · ${props.target.channel?.handle ?? props.target.channel?.displayName ?? ''}`,
    `${t('errorDetail.code')} · ${props.target.lastErrorCode ?? '-'}`,
    `${t('errorDetail.message')} · ${props.target.lastError ?? '-'}`,
    '',
    ...(data.value?.logs ?? []).map(l => [`[${when(l.createdAt)}] ${l.level} ${l.code}${l.attempt ? ` #${l.attempt}` : ''} ${l.errorCode ?? ''} ${l.error ?? ''}`.trim(), pretty(l.detail)].filter(Boolean).join('\n')),
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    toast.show(t('errorDetail.copied'), 'ok')
  }
  catch {
    toast.show(t('errorDetail.copyFailed'), 'bad')
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="t('errorDetail.title')"
    wide
  >
    <div class="flex flex-col gap-4">
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        <dt class="text-muted">
          {{ t('errorDetail.account') }}
        </dt>
        <dd class="flex items-center gap-1.5">
          <UiPlatformChip
            :platform="target.platform"
            compact
          />
          {{ target.channel?.handle || target.channel?.displayName || '-' }}
        </dd>
        <dt class="text-muted">
          {{ t('errorDetail.code') }}
        </dt>
        <dd class="tech">
          {{ target.lastErrorCode ?? '-' }}
        </dd>
        <dt class="text-muted">
          {{ t('errorDetail.message') }}
        </dt>
        <dd class="break-words text-bad">
          {{ target.lastError ?? '-' }}
        </dd>
        <dt class="text-muted">
          {{ t('errorDetail.attempts') }}
        </dt>
        <dd class="tech">
          {{ target.attempts }}
        </dd>
      </dl>

      <div class="flex flex-col gap-2">
        <h3 class="text-sm font-semibold">
          {{ t('errorDetail.history') }}
        </h3>
        <UiSpinner
          v-if="pending"
          class="size-4"
        />
        <p
          v-else-if="!data?.logs.length"
          class="text-sm text-muted"
        >
          {{ t('errorDetail.noLogs') }}
        </p>
        <ol
          v-else
          class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto"
        >
          <li
            v-for="l in data.logs"
            :key="l.id"
            class="flex flex-col gap-1 rounded-control border border-line p-2.5 text-xs"
          >
            <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span class="tech text-muted">{{ when(l.createdAt) }}</span>
              <span
                class="font-semibold uppercase"
                :class="LEVEL_TONE[l.level]"
              >{{ l.level }}</span>
              <span class="tech font-medium">{{ l.code }}</span>
              <span
                v-if="l.attempt"
                class="text-muted"
              >{{ t('errorDetail.attempt', { n: l.attempt }) }}</span>
            </div>
            <p
              v-if="l.error"
              class="break-words"
            >
              <span
                v-if="l.errorCode"
                class="tech text-muted"
              >{{ l.errorCode }} · </span>{{ l.error }}
            </p>
            <details v-if="l.detail">
              <summary class="cursor-pointer text-muted hover:text-fg">
                {{ t('errorDetail.raw') }}
              </summary>
              <pre class="tech mt-1 max-h-60 overflow-auto rounded-control bg-box p-2 text-[11.5px] leading-relaxed whitespace-pre-wrap break-all">{{ pretty(l.detail) }}</pre>
            </details>
          </li>
        </ol>
      </div>
    </div>
    <template #footer>
      <UiButton
        icon="lucide:copy"
        @click="copyAll"
      >
        {{ t('errorDetail.copy') }}
      </UiButton>
      <UiButton
        variant="primary"
        @click="open = false"
      >
        {{ t('common.close') }}
      </UiButton>
    </template>
  </UiModal>
</template>
