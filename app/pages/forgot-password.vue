<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Forgot password. If the operator set up an email provider, the reset link goes out by email. Otherwise the operator
// resets the password with a command on the server.
definePageMeta({ layout: 'auth', auth: 'guest' })
const { t } = useI18n()
useHead({ title: t('auth.forgotTitle') })
const { state } = useAuth()
const { parse } = useApiError()

const email = ref('')
const loading = ref(false)
const error = ref('')
const fields = ref<Record<string, string>>({})
const sent = ref('')
const turnstile = ref<{ getToken: () => Promise<string> }>()

async function submit() {
  error.value = ''
  fields.value = {}
  if (!email.value.trim()) {
    fields.value.email = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    const turnstileToken = turnstile.value ? await turnstile.value.getToken() : undefined
    await $fetch('/api/auth/forgot-password', { method: 'POST', body: { email: email.value, turnstileToken } })
    sent.value = email.value.trim()
  }
  catch (err) {
    if (err instanceof Error && err.message === 'turnstile') error.value = t('apiErrors.turnstile_failed')
    else ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-1">
      <h1>{{ t('auth.forgotTitle') }}</h1>
      <p
        v-if="state?.emailEnabled && !sent"
        class="text-sm text-muted"
      >
        {{ t('auth.forgotLead') }}
      </p>
    </div>

    <template v-if="!state?.emailEnabled">
      <UiBanner>
        {{ t('auth.forgotCe') }}
      </UiBanner>
      <p class="text-sm text-muted">
        {{ t('auth.forgotCommand') }}
      </p>
    </template>

    <UiBanner
      v-else-if="sent"
      tone="ok"
    >
      {{ t('auth.forgotSent', { email: sent }) }}
    </UiBanner>

    <form
      v-else
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="submit"
    >
      <UiBanner
        v-if="error"
        tone="bad"
      >
        {{ error }}
      </UiBanner>
      <UiField
        :label="t('auth.email')"
        :error="fields.email"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="email"
            type="email"
            autocomplete="username"
            inputmode="email"
            :placeholder="t('auth.emailPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
            autofocus
          />
        </template>
      </UiField>
      <AuthTurnstile
        v-if="state?.turnstileSiteKey"
        ref="turnstile"
        :site-key="state.turnstileSiteKey"
      />
      <UiButton
        type="submit"
        variant="primary"
        block
        :loading="loading"
      >
        {{ t('auth.forgotSend') }}
      </UiButton>
    </form>

    <UiButton
      to="/login"
      icon="lucide:arrow-left"
    >
      {{ t('auth.backToLogin') }}
    </UiButton>
  </div>
</template>
