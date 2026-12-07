<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Landing page of the verification email. The link is used with a POST once the page is open in a browser, so mail
// scanners that only fetch the page don't use it up. Works signed in or not.
definePageMeta({ layout: 'auth', auth: 'public' })
const { t } = useI18n()
useHead({ title: t('verifyEmail.title') })
const route = useRoute()
const { state, refresh } = useAuth()

const status = ref<'checking' | 'done' | 'invalid'>('checking')
// How many held posts went back on the schedule. Only then is it worth mentioning them.
const released = ref(0)

onMounted(async () => {
  try {
    const res = await $fetch<{ released: number }>('/api/auth/verify-email', { method: 'POST', body: { token: String(route.params.token) } })
    released.value = res.released
    status.value = 'done'
    if (state.value?.user) await refresh()
  }
  catch {
    status.value = 'invalid'
  }
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <h1>{{ t('verifyEmail.title') }}</h1>

    <p
      v-if="status === 'checking'"
      class="text-muted"
    >
      {{ t('verifyEmail.checking') }}
    </p>

    <template v-else-if="status === 'done'">
      <UiBanner
        tone="ok"
        :title="t('verifyEmail.done')"
      >
        {{ released ? t('verifyEmail.doneBody') : t('verifyEmail.doneBodyNone') }}
      </UiBanner>
      <UiButton
        :to="state?.user ? '/' : '/login'"
        variant="primary"
        block
      >
        {{ t('verifyEmail.continue') }}
      </UiButton>
    </template>

    <template v-else>
      <UiBanner
        tone="bad"
        :title="t('verifyEmail.invalid')"
      >
        {{ t('verifyEmail.invalidBody') }}
      </UiBanner>
      <UiButton
        :to="state?.user ? '/' : '/login'"
        variant="primary"
        block
      >
        {{ t('verifyEmail.continue') }}
      </UiButton>
    </template>
  </div>
</template>
