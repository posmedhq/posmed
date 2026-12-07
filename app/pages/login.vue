<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Sign-in page. The line under the form is AuthLoginFooter, which the cloud layer replaces with its sign-up link.
// "Masuk dengan Google" shows when a Google sign-in client is set up (AuthGoogleButton).
definePageMeta({ layout: 'auth', auth: 'guest' })
const { t } = useI18n()
useHead({ title: t('auth.signIn') })

const route = useRoute()
const { state, refresh } = useAuth()
const { parse } = useApiError()

const email = ref('')
const password = ref('')
const remember = ref(false)
const loading = ref(false)
const error = ref('')
const fields = ref<Record<string, string>>({})
const turnstile = ref<{ getToken: () => Promise<string> }>()
// Second step when 2FA is on: a 6-digit code or a backup code.
const step = ref<'password' | 'mfa'>('password')
const mfaCode = ref('')
// Back from Google: ?mfa=1 means the account has 2FA and the code step takes over, ?sso_error= says what failed.
if (route.query.mfa === '1') step.value = 'mfa'
if (typeof route.query.sso_error === 'string') error.value = t(`apiErrors.${route.query.sso_error}`)

async function submit() {
  error.value = ''
  fields.value = {}
  if (!email.value.trim()) fields.value.email = t('fieldErrors.required')
  if (!password.value) fields.value.password = t('fieldErrors.required')
  if (Object.keys(fields.value).length) return

  loading.value = true
  try {
    const turnstileToken = turnstile.value ? await turnstile.value.getToken() : undefined
    const res = await $fetch<{ mfaRequired: boolean }>('/api/auth/login', { method: 'POST', body: { email: email.value, password: password.value, remember: remember.value, turnstileToken } })
    if (res.mfaRequired) {
      step.value = 'mfa'
      mfaCode.value = ''
      return
    }
    await refresh()
    await navigateTo(safeNext(route.query.next))
  }
  catch (err) {
    if (err instanceof Error && err.message === 'turnstile') error.value = t('apiErrors.turnstile_failed')
    else ({ message: error.value, fields: fields.value } = parse(err))
    password.value = ''
  }
  finally {
    loading.value = false
  }
}

async function submitMfa() {
  error.value = ''
  fields.value = {}
  if (!mfaCode.value.trim()) {
    fields.value.code = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    await $fetch('/api/auth/2fa', { method: 'POST', body: { code: mfaCode.value } })
    await refresh()
    await navigateTo(safeNext(route.query.next))
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
    // The 5-minute ticket expired, go back to the password step.
    if ((err as { data?: { data?: { code?: string } } }).data?.data?.code === 'mfa_expired') {
      step.value = 'password'
      password.value = ''
    }
    mfaCode.value = ''
  }
  finally {
    loading.value = false
  }
}

function backToPassword() {
  step.value = 'password'
  error.value = ''
  fields.value = {}
  password.value = ''
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-1">
      <h1>{{ t('auth.signInTitle') }}</h1>
      <p class="text-muted">
        {{ t('app.tagline') }}
      </p>
    </div>

    <UiBanner
      v-if="error"
      tone="bad"
    >
      {{ error }}
    </UiBanner>

    <form
      v-if="step === 'mfa'"
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="submitMfa"
    >
      <p class="text-sm text-muted">
        {{ t('twoFactor.loginPrompt') }}
      </p>
      <UiField
        :label="t('twoFactor.loginCode')"
        :hint="t('twoFactor.loginHint')"
        :error="fields.code"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="mfaCode"
            class="tech"
            autocomplete="one-time-code"
            inputmode="text"
            placeholder="123 456"
            :invalid="invalid"
            :aria-describedby="describedBy"
            autofocus
          />
        </template>
      </UiField>
      <UiButton
        type="submit"
        variant="primary"
        block
        :loading="loading"
      >
        {{ t('twoFactor.verify') }}
      </UiButton>
      <UiButton
        variant="ghost"
        block
        @click="backToPassword"
      >
        {{ t('auth.backToLogin') }}
      </UiButton>
    </form>

    <form
      v-else
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="submit"
    >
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
      <UiField
        :label="t('auth.password')"
        :error="fields.password"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="password"
            autocomplete="current-password"
            :placeholder="t('auth.passwordPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <div class="flex items-center justify-between gap-3">
        <UiCheckbox
          v-model="remember"
          :label="t('auth.remember')"
        />
        <NuxtLink
          to="/forgot-password"
          class="shrink-0 text-sm font-medium text-accent hover:underline"
        >
          {{ t('auth.forgot') }}
        </NuxtLink>
      </div>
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
        {{ t('auth.signIn') }}
      </UiButton>
      <AuthGoogleButton
        :label="t('auth.withGoogle')"
        :next="safeNext(route.query.next)"
      />
    </form>

    <AuthLoginFooter />
  </div>
</template>
