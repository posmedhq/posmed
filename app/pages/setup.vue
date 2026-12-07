<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// CE setup: owner account and first workspace. Only open while no account exists, checked on the server.
// Name, email, and password are enough. Workspace name and time zone (WIB) are created automatically and can be
// changed in Pengaturan.
definePageMeta({ layout: 'auth', auth: 'public' })
const { t, locale } = useI18n()
useHead({ title: t('setup.title') })

const { state, refresh } = useAuth()
const { parse } = useApiError()

// Setup is closed once an account exists, and always in the cloud. Go to the sign-in page instead of showing a form
// the server will refuse.
if (state.value && !state.value.setupRequired) await navigateTo('/login', { replace: true })

const name = ref('')
const email = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')
const fields = ref<Record<string, string>>({})
const turnstile = ref<{ getToken: () => Promise<string> }>()

async function submit() {
  error.value = ''
  fields.value = {}
  const required = { name, email, password }
  for (const [key, value] of Object.entries(required)) {
    if (!value.value.trim()) fields.value[key] = t('fieldErrors.required')
  }
  if (password.value && [...password.value].length < 8) fields.value.password = t('fieldErrors.too_short')
  if (Object.keys(fields.value).length) return

  loading.value = true
  try {
    const turnstileToken = turnstile.value ? await turnstile.value.getToken() : undefined
    await $fetch('/api/setup', {
      method: 'POST',
      body: { name: name.value, email: email.value, password: password.value, locale: locale.value, turnstileToken },
    })
    await refresh()
    // The first account goes straight to "Setup awal".
    await navigateTo('/start')
  }
  catch (err) {
    if (err instanceof Error && err.message === 'turnstile') error.value = t('apiErrors.turnstile_failed')
    else ({ message: error.value, fields: fields.value } = parse(err))
    if ((err as { data?: { data?: { code?: string } } }).data?.data?.code === 'setup_done') {
      await refresh()
      await navigateTo('/login')
    }
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-1">
      <h1>{{ t('setup.title') }}</h1>
      <p class="text-muted">
        {{ t('setup.intro') }}
      </p>
    </div>

    <UiBanner
      v-if="error"
      tone="bad"
    >
      {{ error }}
    </UiBanner>

    <form
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="submit"
    >
      <UiField
        :label="t('setup.name')"
        :error="fields.name"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="name"
            autocomplete="name"
            :placeholder="t('setup.namePlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
            autofocus
          />
        </template>
      </UiField>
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
          />
        </template>
      </UiField>
      <UiField
        :label="t('auth.password')"
        :hint="password ? undefined : t('setup.passwordHint')"
        :error="fields.password"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="password"
            autocomplete="new-password"
            :placeholder="t('setup.passwordPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
          <UiPasswordMeter
            v-if="!fields.password"
            :password="password"
            :email="email"
            :name="name"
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
        {{ t('setup.submit') }}
      </UiButton>
    </form>
  </div>
</template>
