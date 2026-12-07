<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Data diri: the person's own data that applies across all workspaces, including display language. Team name and time
// zone live in Pengaturan › Tim, so personal and team data don't mix. Email can't be changed until there's email
// verification.
const { t, locale, locales, setLocale } = useI18n()
useHead({ title: t('settings.sections.profile.title') })
const { user, refresh } = useAuth()
const { parse } = useApiError()
const toast = useToast()

const name = ref(user.value?.name ?? '')
const language = ref<string>(user.value?.locale ?? locale.value)
const languages = computed(() => locales.value.map(l => ({ value: l.code, label: l.name ?? l.code })))
const fieldError = ref('')
const error = ref('')
const loading = ref(false)

const avatarBusy = ref(false)
async function saveAvatar(image: string) {
  avatarBusy.value = true
  try {
    await $fetch('/api/account/avatar' as string, { method: 'PUT', body: { image } })
    await refresh()
    toast.show(t('imagePicker.saved'), 'ok')
  }
  catch (err) {
    toast.show(parse(err).message || t('imagePicker.errors.image_unreadable'), 'bad')
  }
  finally {
    avatarBusy.value = false
  }
}
async function removeAvatar() {
  avatarBusy.value = true
  try {
    await $fetch('/api/account/avatar' as string, { method: 'DELETE' })
    await refresh()
    toast.show(t('imagePicker.removed'), 'ok')
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    avatarBusy.value = false
  }
}

async function save() {
  error.value = ''
  fieldError.value = ''
  if (!name.value.trim()) {
    fieldError.value = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    await $fetch('/api/account/profile', { method: 'PATCH', body: { name: name.value, locale: language.value } })
    await refresh()
    if (language.value !== locale.value) await setLocale(language.value as typeof locale.value)
    toast.show(t('settings.saved'), 'ok')
  }
  catch (err) {
    const parsed = parse(err)
    error.value = parsed.message
    fieldError.value = parsed.fields.name ?? ''
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <AppSettingsPanel
    :title="t('settings.sections.profile.title')"
    :sub="t('settings.sections.profile.sub')"
  >
    <div class="mb-1">
      <AppImagePicker
        :name="user?.name ?? ''"
        :src="user?.avatarUrl"
        fallback="posmed"
        :busy="avatarBusy"
        @change="saveAvatar"
        @remove="removeAvatar"
      />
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
      @submit.prevent="save"
    >
      <UiField
        :label="t('settings.displayName')"
        :error="fieldError || undefined"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="name"
            autocomplete="name"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <UiField
        :label="t('settings.emailLabel')"
        :hint="t('settings.emailLocked')"
      >
        <template #default="{ id, describedBy }">
          <UiInput
            :id="id"
            :model-value="user?.email"
            type="email"
            disabled
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <UiField
        :label="t('settings.languageLabel')"
        :hint="t('settings.languageHint')"
      >
        <template #default="{ id, describedBy }">
          <UiSelect
            :id="id"
            v-model="language"
            :options="languages"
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
          {{ t('common.save') }}
        </UiButton>
      </div>
    </form>
  </AppSettingsPanel>
</template>
