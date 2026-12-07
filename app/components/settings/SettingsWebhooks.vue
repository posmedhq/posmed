<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Outgoing webhooks in Pengaturan › Webhook: target URL, events sent, secret (shown once), test send,
// pause, delete, and the last 10 deliveries per webhook. Team owner only.
const { t, te, locale } = useI18n()
const { parse } = useApiError()
const toast = useToast()

// The example URL is set from here because a static attribute containing "//" inside the slot makes vue-tsc
// misread the UiField slot scope.
const URL_PLACEHOLDER = 'https://contoh.id/posmed/webhook'
const EVENTS = ['target.published', 'target.failed', 'target.awaiting_manual'] as const
type Delivery = { id: string, event: string, status: 'pending' | 'sent' | 'failed', attempts: number, responseStatus: number | null, error: string | null, createdAt: number, sentAt: number | null, nextAttemptAt: number }
interface HookView { id: string, url: string, events: string[], status: 'active' | 'disabled', lastStatus: string | null, lastSentAt: number | null, createdAt: number, deliveries: Delivery[] }
const { data, refresh } = await useFetch<{ webhooks: HookView[] }>('/api/webhooks')

const hookUrl = ref('')
const events = ref<Record<string, boolean>>({ 'target.published': true, 'target.failed': true, 'target.awaiting_manual': false })
const fields = ref<Record<string, string>>({})
const creating = ref(false)
const created = ref<{ url: string, secret: string } | null>(null)

async function create() {
  fields.value = {}
  creating.value = true
  try {
    const res = await $fetch<{ secret: string }>('/api/webhooks' as string, { method: 'POST', body: { url: hookUrl.value, events: EVENTS.filter(e => events.value[e]) } })
    created.value = { url: hookUrl.value, secret: res.secret }
    hookUrl.value = ''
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
    toast.show(t('webhooks.copied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

const busy = ref<string | null>(null)
async function test(h: HookView) {
  busy.value = h.id
  try {
    const res = await $fetch<{ ok: boolean, status: number | null, error: string | null }>(`/api/webhooks/${h.id}/test` as string, { method: 'POST' })
    if (res.ok) toast.show(t('webhooks.testOk', { status: res.status }), 'ok')
    else toast.show(t('webhooks.testFailed', { reason: reason(res.error) }), 'bad')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = null
  }
}

async function toggle(h: HookView) {
  try {
    await $fetch(`/api/webhooks/${h.id}` as string, { method: 'PATCH', body: { status: h.status === 'active' ? 'disabled' : 'active' } })
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}

async function redeliver(d: Delivery) {
  try {
    await $fetch(`/api/webhooks/deliveries/${d.id}/retry` as string, { method: 'POST' })
    toast.show(t('webhooks.redeliverQueued'), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}

const removing = ref<HookView | null>(null)
const removeOpen = computed({
  get: () => !!removing.value,
  set: (v) => {
    if (!v) removing.value = null
  },
})
async function remove() {
  if (!removing.value) return
  try {
    await $fetch(`/api/webhooks/${removing.value.id}` as string, { method: 'DELETE' })
    toast.show(t('webhooks.removed'), 'ok')
    removing.value = null
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}

const open = ref<string | null>(null)
const when = (ms: number | null) => ms ? relativeTime(ms, locale.value) : t('apiKeys.never')
// Delivery result: HTTP code from the receiver, or a reason like timeout.
function reason(code: string | null) {
  if (!code) return ''
  if (/^\d+$/.test(code)) return `HTTP ${code}`
  if (code.startsWith('http_')) return `HTTP ${code.slice(5)}`
  return te(`webhooks.errors.${code}`) ? t(`webhooks.errors.${code}`) : code
}
const toneOf = (status: Delivery['status']) => ({ sent: 'ok', failed: 'bad', pending: 'warn' } as const)[status]
</script>

<template>
  <AppSettingsPanel
    id="webhook"
    :title="t('webhooks.title')"
    :sub="t('webhooks.sub')"
    workspace-scope
  >
    <p class="text-[13px] text-muted">
      {{ t('webhooks.intro') }}
      <!-- Payload samples, headers, and signature checks live in Bantuan & API. -->
      <NuxtLink
        to="/help#webhook"
        class="font-medium text-accent hover:underline"
      >{{ t('webhooks.sampleLink') }}</NuxtLink>
    </p>
    <form
      class="flex flex-col gap-3"
      novalidate
      @submit.prevent="create"
    >
      <UiField
        :label="t('webhooks.url')"
        :error="fields.url"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="hookUrl"
            type="url"
            inputmode="url"
            maxlength="500"
            :placeholder="URL_PLACEHOLDER"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <fieldset class="flex flex-col gap-1.5">
        <legend class="mb-1 text-[13px] font-semibold">
          {{ t('webhooks.events') }}
        </legend>
        <UiCheckbox
          v-for="e in EVENTS"
          :key="e"
          v-model="events[e]"
          :label="t(`webhooks.eventLabels.${e.slice('target.'.length)}`)"
        />
        <p
          v-if="fields.events"
          class="text-xs text-bad"
        >
          {{ t('webhooks.eventsRequired') }}
        </p>
      </fieldset>
      <div>
        <UiButton
          type="submit"
          variant="primary"
          icon="lucide:webhook"
          :loading="creating"
        >
          {{ t('webhooks.add') }}
        </UiButton>
      </div>
    </form>

    <div
      v-if="created"
      class="flex flex-col gap-2 rounded-control border border-accent/40 bg-accent-soft p-3"
    >
      <p class="text-[13px] font-medium">
        {{ t('webhooks.createdNote') }}
      </p>
      <div class="flex gap-2">
        <UiInput
          :model-value="created.secret"
          readonly
          class="tech text-xs"
          :aria-label="t('webhooks.secret')"
          @focus="($event.target as HTMLInputElement).select()"
        />
        <UiButton
          icon="lucide:copy"
          @click="copy(created.secret)"
        >
          {{ t('members.copy') }}
        </UiButton>
      </div>
    </div>

    <ul
      v-if="data?.webhooks.length"
      class="divide-y divide-line rounded-control border border-line"
    >
      <li
        v-for="h in data.webhooks"
        :key="h.id"
        class="flex flex-col gap-2 px-3 py-2.5"
      >
        <div class="flex flex-wrap items-center gap-2">
          <Icon
            name="lucide:webhook"
            class="size-4 text-muted"
            aria-hidden="true"
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="tech truncate text-sm font-medium">{{ h.url }}</span>
            <span class="truncate text-xs text-muted">
              {{ h.events.map(e => t(`webhooks.eventShort.${e.slice('target.'.length)}`)).join(', ') }} · {{ h.lastSentAt ? t('webhooks.last', { when: when(h.lastSentAt), result: reason(h.lastStatus) }) : t('webhooks.neverSent') }}
            </span>
          </span>
          <UiBadge
            v-if="h.status === 'disabled'"
            tone="warn"
          >
            {{ t('webhooks.paused') }}
          </UiBadge>
          <div class="flex flex-wrap gap-1">
            <UiButton
              size="sm"
              variant="ghost"
              icon="lucide:send"
              :loading="busy === h.id"
              @click="test(h)"
            >
              {{ t('webhooks.test') }}
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              :icon="h.status === 'active' ? 'lucide:pause' : 'lucide:play'"
              @click="toggle(h)"
            >
              {{ h.status === 'active' ? t('webhooks.pause') : t('webhooks.resume') }}
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="lucide:history"
              :aria-expanded="open === h.id"
              @click="open = open === h.id ? null : h.id"
            >
              {{ t('webhooks.history') }}
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="lucide:trash-2"
              :aria-label="t('webhooks.remove')"
              :title="t('webhooks.remove')"
              @click="removing = h"
            />
          </div>
        </div>
        <div
          v-if="open === h.id"
          class="relative overflow-x-auto"
        >
          <p
            v-if="!h.deliveries.length"
            class="text-xs text-muted"
          >
            {{ t('webhooks.noDeliveries') }}
          </p>
          <table
            v-else
            class="w-full min-w-[480px] text-xs"
          >
            <tbody>
              <tr
                v-for="d in h.deliveries"
                :key="d.id"
                class="border-t border-line/60"
              >
                <td class="py-1.5 pr-3 whitespace-nowrap text-muted">
                  {{ when(d.createdAt) }}
                </td>
                <td class="tech py-1.5 pr-3">
                  {{ d.event }}
                </td>
                <td class="py-1.5 pr-3">
                  <UiBadge :tone="toneOf(d.status)">
                    {{ t(`webhooks.delivery.${d.status}`) }}
                  </UiBadge>
                </td>
                <td class="py-1.5 pr-3 text-muted">
                  {{ d.status === 'sent' ? reason(String(d.responseStatus)) : reason(d.error) }}{{ d.attempts > 1 ? ` · ${t('webhooks.attempts', { n: d.attempts })}` : '' }}
                </td>
                <td class="py-1.5 text-right">
                  <UiButton
                    v-if="d.status === 'failed' && d.event !== 'ping'"
                    size="sm"
                    variant="ghost"
                    icon="lucide:rotate-cw"
                    @click="redeliver(d)"
                  >
                    {{ t('webhooks.redeliver') }}
                  </UiButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </li>
    </ul>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('webhooks.empty') }}
    </p>

    <UiModal
      v-model:open="removeOpen"
      :title="t('webhooks.removeTitle')"
    >
      {{ t('webhooks.removeBody', { url: removing?.url ?? '' }) }}
      <template #footer>
        <UiButton @click="removing = null">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          @click="remove"
        >
          {{ t('webhooks.remove') }}
        </UiButton>
      </template>
    </UiModal>
  </AppSettingsPanel>
</template>
