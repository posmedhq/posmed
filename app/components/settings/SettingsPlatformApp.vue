<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// One OAuth app owned by the CE installer: steps to create the app, client ID and secret, then Save and test.
export interface PlatformAppView {
  // Set by the installer through env for every team, so there is nothing to fill in here.
  managed?: boolean
  clientId: string
  hasSecret: boolean
  configId?: string | null
  tiktokMode?: 'direct' | 'inbox' | null
  status: 'untested' | 'ok' | 'error'
  lastError: string | null
  verifiedAt: number | null
}
// Today's YouTube upload quota usage, Google app only.
export interface YouTubeQuotaView { uploads: number, limit: number, unitsUsed: number, deferred: number, exhausted: boolean, resetAt: number }
const props = defineProps<{ app: 'google' | 'facebook' | 'instagram' | 'threads' | 'tiktok', view: PlatformAppView | null, owner: boolean, open?: boolean, quota?: YouTubeQuotaView | null, redirectUri?: string }>()
const emit = defineEmits<{ saved: [] }>()
const { t, tm, rt, locale } = useI18n()
const { parse } = useApiError()
const toast = useToast()

const ICONS = { google: 'simple-icons:google', facebook: 'simple-icons:facebook', instagram: 'simple-icons:instagram', threads: 'simple-icons:threads', tiktok: 'simple-icons:tiktok' } as const
const PLACEHOLDERS = {
  google: { id: '…apps.googleusercontent.com', secret: 'GOCSPX-…' },
  facebook: { id: '1023456789012345', secret: '••••••••' },
  instagram: { id: '1023456789012345', secret: '••••••••' },
  threads: { id: '1234567890123456', secret: '••••••••' },
  tiktok: { id: 'aw1b2c3d4e5f6g7h', secret: '••••••••' },
} as const

const clientId = ref(props.view?.clientId ?? '')
const clientSecret = ref('')
const configId = ref(props.view?.configId ?? '')
const tiktokMode = ref<string>(props.view?.tiktokMode ?? 'direct')
const modeOptions = computed(() => (['direct', 'inbox'] as const).map(m => ({ value: m, label: t(`platformApps.tiktok.modes.${m}`) })))
const fields = ref<Record<string, string>>({})
const busy = ref(false)
const result = ref<{ ok: boolean, reason?: string, detail?: string } | null>(null)
const steps = computed(() => (tm(`platformApps.${props.app}.steps`) as unknown[]).map(s => rt(s as Parameters<typeof rt>[0])))
const tone = computed(() => props.view ? ({ ok: 'ok', error: 'bad', untested: 'neutral' } as const)[props.view.status] : 'neutral')
const quotaPct = computed(() => props.quota ? Math.min(100, Math.round(props.quota.uploads / Math.max(1, props.quota.limit) * 100)) : 0)
const quotaTone = computed(() => props.quota?.exhausted || quotaPct.value >= 100 ? 'bg-bad' : quotaPct.value >= 80 ? 'bg-warn' : 'bg-accent')
const resetTime = computed(() => props.quota ? new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(props.quota.resetAt) : '')
const verified = computed(() => props.view?.verifiedAt ? relativeTime(props.view.verifiedAt, locale.value) : '')

// Save then test right away, so the installer sees the result in one step.
async function saveAndTest() {
  fields.value = {}
  result.value = null
  busy.value = true
  try {
    await $fetch(`/api/platforms/${props.app}` as string, { method: 'PUT', body: { clientId: clientId.value, clientSecret: clientSecret.value, ...(props.app === 'facebook' || props.app === 'instagram' ? { configId: configId.value } : {}), ...(props.app === 'tiktok' ? { tiktokMode: tiktokMode.value } : {}) } })
    clientSecret.value = ''
    result.value = await $fetch<{ ok: boolean, reason?: string, detail?: string }>(`/api/platforms/${props.app}/test` as string, { method: 'POST' })
    toast.show(result.value.ok ? t('platformApps.valid') : t('platformApps.savedInvalid'), result.value.ok ? 'ok' : 'bad')
    emit('saved')
  }
  catch (err) {
    const parsed = parse(err)
    fields.value = parsed.fields
    if (parsed.message) toast.show(parsed.message, 'bad')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <details
    class="group rounded-control border border-line"
    :open="open"
  >
    <summary class="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
      <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-box">
        <Icon
          :name="ICONS[app]"
          class="size-4.5"
          aria-hidden="true"
        />
      </span>
      <span class="flex min-w-0 flex-1 flex-col">
        <b class="text-sm">{{ t(`platformApps.${app}.name`) }}</b>
        <span class="truncate text-xs text-muted">
          {{ t(`platformApps.${app}.for`) }}
          <template v-if="quota">· <span :class="quota.exhausted || quotaPct >= 80 ? 'font-medium text-warn' : ''">{{ t('platformApps.quota.short', { n: quota.uploads, limit: quota.limit }) }}</span></template>
        </span>
      </span>
      <UiBadge :tone="tone">
        {{ view?.managed ? t('platformApps.managed') : view ? t(`storage.status.${view.status}`) : t('platformApps.notSet') }}
      </UiBadge>
      <Icon
        name="lucide:chevron-down"
        class="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
        aria-hidden="true"
      />
    </summary>

    <div class="flex flex-col gap-4 border-t border-line p-4">
      <div
        v-if="quota"
        class="flex flex-col gap-2 rounded-control border border-line bg-box/40 p-3"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
          <span class="font-medium">{{ t('platformApps.quota.title') }}</span>
          <span class="tech text-muted">{{ t('platformApps.quota.used', { n: quota.uploads, limit: quota.limit }) }}</span>
        </div>
        <span
          class="h-2 overflow-hidden rounded-full bg-box"
          role="meter"
          :aria-valuenow="quota.uploads"
          aria-valuemin="0"
          :aria-valuemax="quota.limit"
          :aria-label="t('platformApps.quota.title')"
        >
          <span
            class="block h-full"
            :class="quotaTone"
            :style="{ width: `${quotaPct}%` }"
          />
        </span>
        <span class="text-xs text-muted">
          {{ quota.exhausted ? t('platformApps.quota.exhausted', { time: resetTime }) : t('platformApps.quota.reset', { time: resetTime }) }}
          <template v-if="quota.deferred">· {{ t('platformApps.quota.deferred', { n: quota.deferred }) }}</template>
        </span>
      </div>
      <p
        v-if="view?.managed"
        class="text-[13px] text-muted"
      >
        {{ t('platformApps.managedBody') }}
      </p>
      <!-- Structured guide when this platform has one, otherwise the text steps from the translations. -->
      <SettingsPlatformGuide
        v-else-if="app in PLATFORM_GUIDES"
        :app="app as keyof typeof PLATFORM_GUIDES"
        :redirect-uri="redirectUri ?? ''"
      />
      <ol
        v-else
        class="flex list-decimal flex-col gap-1 pl-5 text-[13px] text-muted marker:text-muted"
      >
        <li
          v-for="(s, i) in steps"
          :key="i"
        >
          {{ s }}
        </li>
      </ol>

      <form
        v-if="!view?.managed"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="saveAndTest"
      >
        <div class="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <UiField
            :label="t(`platformApps.${app}.idLabel`)"
            :error="fields.clientId || undefined"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="clientId"
                class="tech"
                autocomplete="off"
                :placeholder="PLACEHOLDERS[app].id"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            :label="t(`platformApps.${app}.secretLabel`)"
            :hint="view?.hasSecret ? t('storage.keepSecretHint') : undefined"
            :error="fields.clientSecret || undefined"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiPasswordInput
                :id="id"
                v-model="clientSecret"
                autocomplete="off"
                :placeholder="view?.hasSecret ? '••••••••' : PLACEHOLDERS[app].secret"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            v-if="app === 'facebook' || app === 'instagram'"
            :label="t(`platformApps.${app}.configLabel`)"
            :hint="t(`platformApps.${app}.configHint`)"
            :error="fields.configId || undefined"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="configId"
                class="tech"
                autocomplete="off"
                inputmode="numeric"
                placeholder="1234567890123456"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            v-if="app === 'tiktok'"
            :label="t('platformApps.tiktok.modeLabel')"
            :hint="t('platformApps.tiktok.modeHint')"
            :error="fields.tiktokMode || undefined"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiSelect
                :id="id"
                v-model="tiktokMode"
                :options="modeOptions"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
        </div>
        <div
          v-if="owner"
          class="flex flex-wrap items-center gap-3"
        >
          <UiButton
            type="submit"
            variant="primary"
            :loading="busy"
          >
            {{ t('platformApps.saveTest') }}
          </UiButton>
          <span
            v-if="!result && view?.status === 'ok' && verified"
            class="text-xs text-muted"
          >
            {{ t('platformApps.verified', { time: verified }) }}
          </span>
        </div>
      </form>

      <UiBanner
        v-if="result && !result.ok"
        tone="bad"
      >
        {{ t(`platformApps.errors.${result.reason}`) }}
        <span
          v-if="result.detail"
          class="tech mt-1 block text-xs break-all"
        >{{ result.detail }}</span>
      </UiBanner>
      <p
        v-else-if="!result && view?.status === 'error' && view.lastError"
        class="tech text-xs break-all text-bad"
      >
        {{ view.lastError }}
      </p>
    </div>
  </details>
</template>
