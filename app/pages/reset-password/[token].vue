<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Set a new password from the email link. The link is single-use, and all old sessions are revoked on success.
definePageMeta({ layout: 'auth', auth: 'public' })
const { t } = useI18n()
useHead({ title: t('auth.resetTitle') })
const route = useRoute()
const { parse } = useApiError()
const toast = useToast()

const password = ref('')
const confirm = ref('')
const loading = ref(false)
const error = ref('')
const expired = ref(false)
const fields = ref<Record<string, string>>({})

async function submit() {
  error.value = ''
  fields.value = {}
  if (!password.value) fields.value.password = t('fieldErrors.required')
  else if (password.value !== confirm.value) fields.value.confirm = t('auth.passwordMismatch')
  if (Object.keys(fields.value).length) return
  loading.value = true
  try {
    await $fetch('/api/auth/reset-password', { method: 'POST', body: { token: String(route.params.token), password: password.value } })
    toast.show(t('auth.resetDone'), 'ok')
    await navigateTo('/login')
  }
  catch (err) {
    const parsed = parse(err)
    if (parsed.code === 'reset_link_invalid') expired.value = true
    else ({ message: error.value, fields: fields.value } = parsed)
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <h1>{{ t('auth.resetTitle') }}</h1>

    <template v-if="expired">
      <UiBanner tone="bad">
        {{ t('apiErrors.reset_link_invalid') }}
      </UiBanner>
      <UiButton
        to="/forgot-password"
        variant="primary"
      >
        {{ t('auth.resetAgain') }}
      </UiButton>
    </template>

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
        :label="t('auth.newPassword')"
        :error="fields.password"
        :hint="t('setup.passwordHint')"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="password"
            autocomplete="new-password"
            :invalid="invalid"
            :aria-describedby="describedBy"
            autofocus
          />
        </template>
      </UiField>
      <UiField
        :label="t('auth.confirmPassword')"
        :error="fields.confirm"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="confirm"
            autocomplete="new-password"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <UiButton
        type="submit"
        variant="primary"
        block
        :loading="loading"
      >
        {{ t('auth.resetSave') }}
      </UiButton>
    </form>
  </div>
</template>
