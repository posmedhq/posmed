<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Two notices from the instance admin, above every app page: an announcement (maintenance, a platform outage), which
// can be closed until its text changes, and a reminder when an admin is signed in as this user from the console.
const { t, locale } = useI18n()
const { state, logout } = useAuth()

const announcement = computed(() => state.value?.announcement ?? null)
const text = computed(() => announcement.value ? (locale.value === 'en' ? announcement.value.text.en || announcement.value.text.id : announcement.value.text.id || announcement.value.text.en) : '')
// Closing is kept in a cookie so the server already knows on the next load and the banner doesn't flash in and out.
// It remembers the announcement's id (or its text for older data), so a new announcement shows again.
const closed = useCookie<string | null>('posmed-announcement-closed', { default: () => null, maxAge: 60 * 60 * 24 * 90, sameSite: 'lax' })
const mark = computed(() => announcement.value?.id ?? text.value)
function close() {
  closed.value = mark.value
}
</script>

<template>
  <UiBanner
    v-if="state?.user?.impersonated"
    tone="warn"
  >
    <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span>{{ t('admin.impersonating', { email: state.user.email }) }}</span>
      <UiButton
        size="sm"
        @click="logout"
      >
        {{ t('admin.leave') }}
      </UiButton>
    </div>
  </UiBanner>
  <UiBanner
    v-if="text && closed !== mark"
    :tone="announcement?.tone === 'warn' ? 'warn' : 'info'"
  >
    <div class="flex items-start justify-between gap-4">
      <span>{{ text }}</span>
      <button
        type="button"
        class="shrink-0 text-muted hover:text-fg"
        :aria-label="t('admin.closeAnnouncement')"
        @click="close"
      >
        <Icon
          name="lucide:x"
          class="size-4"
          aria-hidden="true"
        />
      </button>
    </div>
  </UiBanner>
</template>
