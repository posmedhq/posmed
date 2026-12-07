<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Pengaturan › Notifikasi: the Telegram channel (bot token and chat ID) and which events get sent there.
// In-app notifications (the bell) always record every type. Email comes later.
const { t, locale } = useI18n()
useHead({ title: t('settings.sections.notifications.title') })
const { workspace } = useAuth()
const { parse } = useApiError()
const toast = useToast()
const owner = computed(() => workspace.value?.role === 'owner')

interface TelegramView {
  enabled: boolean
  chatId: string | null
  botUsername: string | null
  events: Record<NotificationKind, boolean>
  hasToken: boolean
  status: 'untested' | 'ok' | 'error'
  lastError: string | null
  verifiedAt: number | null
}
const { data } = await useFetch<{ telegram: TelegramView }>('/api/notification-settings')
const saved = computed(() => data.value?.telegram)

const enabled = ref(false)
const token = ref('')
const chatId = ref('')
const events = ref<Record<NotificationKind, boolean>>({ published: true, failed: true, awaiting_manual: true, reauth_required: true, ingested: false, storage_full: true })
watch(saved, (v) => {
  if (!v) return
  enabled.value = v.enabled
  chatId.value = v.chatId ?? ''
  events.value = { ...v.events }
  token.value = ''
}, { immediate: true })

// When the bot is set up for the first time, "Aktifkan" switches on once the token and chat ID are filled in, so
// saving doesn't look done while no messages actually go out. If the user already touched the toggle, or the bot was
// set up before, leave the choice alone.
let enabledTouched = false
let autoEnabling = false
watch(enabled, () => {
  if (!autoEnabling) enabledTouched = true
  autoEnabling = false
})
watch([token, chatId], ([tk, chat]) => {
  if (saved.value?.hasToken || enabledTouched || enabled.value) return
  if (tk.trim() && chat.trim()) {
    autoEnabling = true
    enabled.value = true
  }
})

const fields = ref<Record<string, string>>({})
const saving = ref(false)
async function save(quiet = false) {
  fields.value = {}
  saving.value = true
  try {
    const res = await $fetch<{ telegram: TelegramView }>('/api/notification-settings', { method: 'PUT', body: { telegram: { enabled: enabled.value, chatId: chatId.value, token: token.value, events: events.value } } })
    data.value = res
    if (!quiet) toast.show(t('notifySettings.saved'), 'ok')
    return true
  }
  catch (err) {
    const e = parse(err)
    fields.value = e.fields
    if (e.message) toast.show(e.message, 'bad')
    return false
  }
  finally {
    saving.value = false
  }
}

// "Kirim tes" saves changed fields first, so what gets tested matches what's on screen.
const testing = ref(false)
async function test() {
  testing.value = true
  try {
    if (!await save(true)) return
    const res = await $fetch<{ ok: boolean, error: string | null, telegram: TelegramView }>('/api/notification-settings/telegram-test', { method: 'POST' })
    data.value = { telegram: res.telegram }
    toast.show(res.ok ? t('notifySettings.testSent') : t('notifySettings.testFailed', { error: res.error }), res.ok ? 'ok' : 'bad')
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    testing.value = false
  }
}

// "Cari chat": reads messages the bot just received, then the user picks the chat.
const chats = ref<{ id: string, type: string, name: string }[] | null>(null)
const finding = ref(false)
async function findChats() {
  fields.value = {}
  finding.value = true
  try {
    const res = await $fetch<{ chats: { id: string, type: string, name: string }[] }>('/api/notification-settings/telegram-chats', { method: 'POST', body: { token: token.value } })
    chats.value = res.chats
    if (res.chats.length === 1) chatId.value = res.chats[0]!.id
  }
  catch (err) {
    const e = parse(err)
    fields.value = e.fields
    if (e.message) toast.show(e.message, 'bad')
  }
  finally {
    finding.value = false
  }
}

const statusTone = computed(() => ({ ok: 'ok', error: 'bad', untested: 'neutral' } as const)[saved.value?.status ?? 'untested'])
const verified = computed(() => saved.value?.verifiedAt ? relativeTime(saved.value.verifiedAt, locale.value) : '')
const canTest = computed(() => !!chatId.value && (!!token.value || !!saved.value?.hasToken))
const EVENT_ORDER: NotificationKind[] = ['published', 'failed', 'awaiting_manual', 'reauth_required', 'ingested', 'storage_full']
</script>

<template>
  <div class="flex flex-col gap-6">
    <AppSettingsPanel
      :title="t('settings.sections.notifications.title')"
      :sub="t('settings.sections.notifications.sub')"
      workspace-scope
    >
      <template #actions>
        <UiBadge
          v-if="saved?.hasToken"
          :tone="statusTone"
        >
          {{ t(`notifySettings.status.${saved.status}`) }}
        </UiBadge>
      </template>

      <UiBanner v-if="!owner">
        {{ t('settings.ownerOnly') }}
      </UiBanner>
      <form
        v-else
        class="flex flex-col gap-5"
        novalidate
        @submit.prevent="save()"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <span class="inline-flex size-9 items-center justify-center rounded-control bg-[#229ED9]/10 text-[#229ED9]">
              <Icon
                name="simple-icons:telegram"
                class="size-5"
                aria-hidden="true"
              />
            </span>
            <span class="flex flex-col">
              <b class="text-sm">Telegram</b>
              <span class="text-xs text-muted">{{ saved?.botUsername ? `@${saved.botUsername}` : t('notifySettings.noBot') }}</span>
            </span>
          </div>
          <UiSwitch
            v-model="enabled"
            :label="t('notifySettings.enable')"
          />
        </div>

        <UiBanner
          v-if="saved?.status === 'error' && saved.lastError"
          tone="bad"
        >
          {{ t('notifySettings.lastError', { error: saved.lastError }) }}
        </UiBanner>

        <ol class="flex list-decimal flex-col gap-1 pl-5 text-[13px] text-muted">
          <li>
            <i18n-t keypath="notifySettings.step1">
              <template #botfather>
                <a
                  href="https://t.me/BotFather"
                  target="_blank"
                  rel="noopener"
                  class="font-medium text-accent hover:underline"
                >@BotFather</a>
              </template>
            </i18n-t>
          </li>
          <li>{{ t('notifySettings.step2') }}</li>
          <li>{{ t('notifySettings.step3') }}</li>
        </ol>

        <div class="grid gap-4 sm:grid-cols-2">
          <UiField
            :label="t('notifySettings.token')"
            :hint="saved?.hasToken ? t('storage.keepSecretHint') : undefined"
            :error="fields.token"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiPasswordInput
                :id="id"
                v-model="token"
                autocomplete="off"
                :placeholder="saved?.hasToken ? '••••••••••' : '123456789:AA…'"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            :label="t('notifySettings.chatId')"
            :hint="t('notifySettings.chatIdHint')"
            :error="fields.chatId"
          >
            <template #default="{ id, invalid, describedBy }">
              <div class="flex gap-2">
                <UiInput
                  :id="id"
                  v-model="chatId"
                  class="tech"
                  placeholder="-1001234567890"
                  :invalid="invalid"
                  :aria-describedby="describedBy"
                />
                <UiButton
                  icon="lucide:search"
                  :loading="finding"
                  :disabled="!token && !saved?.hasToken"
                  @click="findChats"
                >
                  {{ t('notifySettings.findChat') }}
                </UiButton>
              </div>
            </template>
          </UiField>
        </div>

        <div
          v-if="chats"
          class="flex flex-col gap-2 rounded-control border border-line p-3"
        >
          <p
            v-if="!chats.length"
            class="text-[13px] text-muted"
          >
            {{ t('notifySettings.noChats') }}
          </p>
          <template v-else>
            <p class="text-[13px] text-muted">
              {{ t('notifySettings.pickChat') }}
            </p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="c in chats"
                :key="c.id"
                type="button"
                class="flex items-center gap-2 rounded-control border px-3 py-1.5 text-left text-[13px] transition-colors"
                :class="chatId === c.id ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-box'"
                :aria-pressed="chatId === c.id"
                @click="chatId = c.id"
              >
                <Icon
                  :name="c.type === 'private' ? 'lucide:user' : c.type === 'channel' ? 'lucide:megaphone' : 'lucide:users'"
                  class="size-4"
                  aria-hidden="true"
                />
                <span class="font-medium">{{ c.name }}</span>
                <span class="tech text-xs text-muted">{{ c.id }}</span>
              </button>
            </div>
          </template>
        </div>

        <fieldset class="flex flex-col gap-2.5">
          <legend class="mb-2 text-sm font-semibold">
            {{ t('notifySettings.sendFor') }}
          </legend>
          <UiCheckbox
            v-for="e in EVENT_ORDER"
            :key="e"
            v-model="events[e]"
            :label="t(`notifySettings.events.${e}`)"
          />
          <p class="text-xs text-muted">
            {{ t('notifySettings.inAppNote') }}
          </p>
        </fieldset>

        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <span
            v-if="verified"
            class="mr-auto text-xs text-muted"
          >{{ t('notifySettings.verified', { when: verified }) }}</span>
          <UiButton
            icon="lucide:send"
            :loading="testing"
            :disabled="!canTest"
            @click="test"
          >
            {{ t('notifySettings.test') }}
          </UiButton>
          <UiButton
            type="submit"
            variant="primary"
            :loading="saving"
          >
            {{ t('common.save') }}
          </UiButton>
        </div>
      </form>
    </AppSettingsPanel>

    <!-- Calendar subscriptions sit here too: another way to keep an eye on the schedule outside Posmed. -->
    <SettingsCalendarFeeds />
  </div>
</template>
