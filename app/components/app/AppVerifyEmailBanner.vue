<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Shown on every app page while the signed-in user's email isn't verified, and only when Posmed can send email.
// Posts of workspaces they own are held at send time until then (server/publishing/email-hold.ts).
const { t } = useI18n()
const { state } = useAuth()
const { parse } = useApiError()
const toast = useToast()
const sending = ref(false)

const show = computed(() => !!state.value?.emailEnabled && state.value.user && !state.value.user.emailVerified)

async function resend() {
  sending.value = true
  try {
    await $fetch('/api/auth/verify-email/resend', { method: 'POST' })
    toast.show(t('verifyEmail.resent', { email: state.value?.user?.email ?? '' }), 'ok')
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    sending.value = false
  }
}
</script>

<template>
  <UiBanner
    v-if="show"
    tone="warn"
    :title="t('verifyEmail.bannerTitle')"
  >
    <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span>{{ t('verifyEmail.bannerBody', { email: state?.user?.email ?? '' }) }}</span>
      <UiButton
        size="sm"
        class="shrink-0 self-start sm:self-auto"
        :loading="sending"
        @click="resend"
      >
        {{ t('verifyEmail.resend') }}
      </UiButton>
    </div>
  </UiBanner>
</template>
