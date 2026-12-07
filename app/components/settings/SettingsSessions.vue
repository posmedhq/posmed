<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Active sessions: list of signed-in devices, sign out one, or sign out all other sessions.
const { t, locale } = useI18n()
const toast = useToast()
const { parse } = useApiError()

interface SessionRow {
  id: string
  userAgent: string | null
  ip: string | null
  createdAt: number
  lastSeenAt: number
  current: boolean
}

const { data, refresh } = await useFetch<{ sessions: SessionRow[] }>('/api/auth/sessions')
const sessions = computed(() => data.value?.sessions ?? [])
const others = computed(() => sessions.value.filter(s => !s.current).length)
const busy = ref<string | null>(null)

function deviceName(s: SessionRow) {
  const d = describeUserAgent(s.userAgent)
  return d ? `${d.browser} · ${d.os}` : t('settings.unknownDevice')
}

async function revoke(s: SessionRow) {
  busy.value = s.id
  try {
    await $fetch(`/api/auth/sessions/${s.id}`, { method: 'DELETE' })
    toast.show(t('settings.revoked'), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = null
  }
}

async function revokeOthers() {
  busy.value = 'others'
  try {
    const res = await $fetch<{ revoked: number }>('/api/auth/sessions/revoke-others', { method: 'POST' })
    toast.show(t('settings.revokedOthers', { n: res.revoked }), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = null
  }
}
</script>

<template>
  <AppSettingsPanel
    :title="t('settings.sections.sessions.title')"
    :sub="t('settings.sections.sessions.sub')"
  >
    <template #actions>
      <UiButton
        :disabled="others === 0"
        :loading="busy === 'others'"
        @click="revokeOthers"
      >
        {{ t('settings.revokeOthers') }}
      </UiButton>
    </template>
    <div class="relative -mx-4 -my-4 overflow-x-auto">
      <table class="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr class="border-b border-line text-[13px] text-muted">
            <th class="px-4 py-3 font-medium">
              {{ t('settings.colDevice') }}
            </th>
            <th class="px-4 py-3 font-medium">
              {{ t('settings.colIp') }}
            </th>
            <th class="px-4 py-3 font-medium">
              {{ t('settings.colLastSeen') }}
            </th>
            <th class="px-4 py-3">
              <span class="sr-only">{{ t('settings.colAction') }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in sessions"
            :key="s.id"
            class="border-b border-line last:border-0"
          >
            <td class="px-4 py-3">
              <span class="inline-flex flex-wrap items-center gap-2">
                {{ deviceName(s) }}
                <UiBadge
                  v-if="s.current"
                  tone="ok"
                >
                  {{ t('settings.current') }}
                </UiBadge>
              </span>
            </td>
            <td class="tech px-4 py-3 text-muted">
              {{ s.ip ?? t('settings.unknownIp') }}
            </td>
            <td class="px-4 py-3 text-muted">
              {{ relativeTime(s.lastSeenAt, locale) }}
            </td>
            <td class="px-4 py-3 text-right">
              <UiButton
                v-if="!s.current"
                size="sm"
                :loading="busy === s.id"
                @click="revoke(s)"
              >
                {{ t('settings.revoke') }}
              </UiButton>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </AppSettingsPanel>
</template>
