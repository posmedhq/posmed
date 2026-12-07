<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// System status for CE operators: an all-good or problem summary, four numbers (last cron,
// queue, YouTube quota, storage), and a component table with the last check and fix links.
// Hidden by an edition that runs the infrastructure for its customers (the cloud), see server/api/status.get.ts.
if (useAppConfig().posmed.menu.more.status?.hidden) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
const { t, locale } = useI18n()
const { version, edition } = useRuntimeConfig().public
useHead({ title: t('nav.status') })
const { workspace } = useAuth()
const tz = computed(() => workspace.value?.timezone ?? 'Asia/Jakarta')

type Tone = 'ok' | 'warn' | 'bad' | 'off'
interface Component { key: string, tone: Tone, checkedAt: number | null, note: string, params?: Record<string, string | number>, link?: string }
interface Status {
  overall: Tone
  scheduler: { lastRunAt: number | null }
  queue: { running: number, waiting: number, late: number }
  storage: { driver: string | null, files: number, bytes: number }
  components: Component[]
  youtubeQuota: { uploads: number, limit: number, resetAt: number } | null
  now: number
}
const { data, refresh } = await useFetch<Status>('/api/status')
// Refresh every 30 seconds so the last cron and queue stay current while the page is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => refresh(), 30_000)
})
onBeforeUnmount(() => clearInterval(timer))

const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', off: 'text-muted' }
const TONE_PILL: Record<Tone, string> = { ok: 'bg-ok-bg text-ok', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', off: 'bg-box text-muted' }
// Test email to the owner who pressed the button, to confirm the provider and sender domain are set up right.
const toast = useToast()
const testingEmail = ref(false)
async function testEmail() {
  testingEmail.value = true
  try {
    const res = await $fetch<{ to: string }>('/api/system/email-test', { method: 'POST' })
    toast.show(t('systemStatus.emailSent', { email: res.to }), 'ok')
  }
  catch (err) {
    const detail = (err as { data?: { data?: { detail?: string } } })?.data?.data?.detail
    toast.show(detail ? `${t('apiErrors.email_send_failed')} ${detail}` : t('apiErrors.email_send_failed'), 'bad', 12000)
  }
  finally {
    testingEmail.value = false
  }
}
const ago = (ms: number | null) => ms ? relativeTime(ms, locale.value) : '-'
const gb = (bytes: number) => (bytes / 1024 ** 3).toLocaleString(locale.value, { maximumFractionDigits: 2 })
// Notes with a count pick the singular or plural form ("1 account", "2 accounts").
const noteText = (c: Component) => t(`systemStatus.notes.${c.note}`, { ...c.params, ...(c.params?.driver ? { driver: t(`systemStatus.drivers.${c.params.driver}`, String(c.params.driver)) } : {}) }, typeof c.params?.n === 'number' ? c.params.n : 1)
</script>

<template>
  <div
    v-if="data"
    class="flex flex-col gap-5"
  >
    <div class="flex flex-wrap items-center gap-3">
      <h1>{{ t('nav.status') }}</h1>
      <span
        class="rounded-full px-2.5 py-0.5 text-xs font-semibold"
        :class="TONE_PILL[data.overall]"
      >{{ t(`systemStatus.overall.${data.overall}`) }}</span>
      <span class="tech ml-auto text-xs text-muted">Posmed {{ version }} · {{ edition === 'cloud' ? 'Cloud' : 'CE' }}</span>
    </div>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="flex flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card">
        <span class="text-[13px] text-muted">{{ t('systemStatus.tiles.cron') }}</span>
        <span
          class="text-lg font-semibold"
          :class="TONE_TEXT[data.components[0]?.tone ?? 'off']"
        >{{ ago(data.scheduler.lastRunAt) }}</span>
        <span class="text-xs text-muted">{{ t('systemStatus.tiles.cronNote') }}</span>
      </div>
      <div class="flex flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card">
        <span class="text-[13px] text-muted">{{ t('systemStatus.tiles.queue') }}</span>
        <span
          class="text-lg font-semibold"
          :class="data.queue.late ? 'text-warn' : 'text-fg'"
        >{{ t('systemStatus.tiles.late', { n: data.queue.late }) }}</span>
        <span class="text-xs text-muted">{{ t('systemStatus.tiles.queueNote', { running: data.queue.running, waiting: data.queue.waiting }) }}</span>
      </div>
      <div class="flex flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card">
        <span class="text-[13px] text-muted">{{ t('systemStatus.tiles.youtube') }}</span>
        <span class="tech text-lg font-semibold">{{ data.youtubeQuota ? `${data.youtubeQuota.uploads} / ${data.youtubeQuota.limit}` : '-' }}</span>
        <span class="text-xs text-muted">{{ data.youtubeQuota ? t('systemStatus.tiles.youtubeNote', { time: zonedParts(data.youtubeQuota.resetAt, tz).time }) : t('systemStatus.notes.notSet') }}</span>
      </div>
      <div class="flex flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card">
        <span class="text-[13px] text-muted">{{ t('systemStatus.tiles.storage') }}</span>
        <span class="tech text-lg font-semibold">{{ gb(data.storage.bytes) }} GB</span>
        <span class="text-xs text-muted">{{ t('systemStatus.tiles.storageNote', { n: data.storage.files, driver: data.storage.driver ? t(`systemStatus.drivers.${data.storage.driver}`, data.storage.driver) : '-' }) }}</span>
      </div>
    </div>

    <UiCard :padded="false">
      <div class="relative overflow-x-auto">
        <table class="w-full min-w-[640px] text-sm">
          <thead>
            <tr class="border-b border-line text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th class="px-4 py-2.5">
                {{ t('systemStatus.cols.component') }}
              </th>
              <th class="px-4 py-2.5">
                {{ t('systemStatus.cols.status') }}
              </th>
              <th class="px-4 py-2.5">
                {{ t('systemStatus.cols.checked') }}
              </th>
              <th class="px-4 py-2.5">
                {{ t('systemStatus.cols.note') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="c in data.components"
              :key="c.key"
              class="border-b border-line/60 last:border-0"
            >
              <td class="px-4 py-3 font-medium">
                {{ t(`systemStatus.components.${c.key}`) }}
              </td>
              <td
                class="px-4 py-3 font-semibold"
                :class="TONE_TEXT[c.tone]"
              >
                {{ t(`systemStatus.tones.${c.tone}`) }}
              </td>
              <td class="px-4 py-3 text-muted">
                {{ ago(c.checkedAt) }}
              </td>
              <td class="px-4 py-3 text-muted">
                {{ noteText(c) }}
                <button
                  v-if="c.key === 'email' && c.tone === 'ok' && workspace?.role === 'owner'"
                  type="button"
                  class="ml-1 font-medium text-accent hover:underline disabled:opacity-50"
                  :disabled="testingEmail"
                  @click="testEmail"
                >
                  {{ t('systemStatus.emailTest') }}
                </button>
                <NuxtLink
                  v-if="c.link && c.tone !== 'ok'"
                  :to="c.link"
                  class="ml-1 font-medium text-accent hover:underline"
                >{{ t('systemStatus.fix') }}</NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UiCard>
  </div>
</template>
