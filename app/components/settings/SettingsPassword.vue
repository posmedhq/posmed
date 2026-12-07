<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Change password: current password, new password, and repeat new password.
// On success all other sessions are signed out, this one stays signed in.
const { t } = useI18n()
const { user } = useAuth()
const { parse } = useApiError()
const toast = useToast()

const current = ref('')
const next = ref('')
const repeat = ref('')
const fields = ref<Record<string, string>>({})
const error = ref('')
const loading = ref(false)

async function save() {
  error.value = ''
  fields.value = {}
  if (!current.value) fields.value.currentPassword = t('fieldErrors.required')
  if (!next.value) fields.value.newPassword = t('fieldErrors.required')
  if (next.value && repeat.value !== next.value) fields.value.repeat = t('fieldErrors.password_mismatch')
  if (Object.keys(fields.value).length) return
  loading.value = true
  try {
    const res = await $fetch<{ revoked: number }>('/api/account/password', { method: 'POST', body: { currentPassword: current.value, newPassword: next.value } })
    current.value = ''
    next.value = ''
    repeat.value = ''
    toast.show(res.revoked ? t('settings.passwordChangedRevoked', { n: res.revoked }) : t('settings.passwordChanged'), 'ok')
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <AppSettingsPanel
    :title="t('settings.sections.password.title')"
    :sub="t('settings.sections.password.sub')"
  >
    <UiBanner
      v-if="error"
      tone="bad"
    >
      {{ error }}
    </UiBanner>
    <form
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="save"
    >
      <input
        type="text"
        autocomplete="username"
        :value="user?.email"
        class="hidden"
        aria-hidden="true"
        tabindex="-1"
      >
      <UiField
        :label="t('settings.currentPassword')"
        :error="fields.currentPassword"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="current"
            autocomplete="current-password"
            :placeholder="t('settings.currentPasswordPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <UiField
        :label="t('settings.newPassword')"
        :error="fields.newPassword"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="next"
            autocomplete="new-password"
            :placeholder="t('settings.newPasswordPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
          <UiPasswordMeter
            v-if="!fields.newPassword"
            :password="next"
            :email="user?.email"
            :name="user?.name"
          />
        </template>
      </UiField>
      <UiField
        :label="t('settings.repeatPassword')"
        :error="fields.repeat"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiPasswordInput
            :id="id"
            v-model="repeat"
            autocomplete="new-password"
            :placeholder="t('settings.repeatPasswordPlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <div>
        <UiButton
          type="submit"
          variant="primary"
          :loading="loading"
        >
          {{ t('settings.changePassword') }}
        </UiButton>
      </div>
    </form>
  </AppSettingsPanel>
</template>
