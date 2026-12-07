<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Modal for creating a new workspace. It becomes the active workspace right away.
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const { refresh } = useAuth()
const { parse } = useApiError()
const toast = useToast()

const name = ref('')
const error = ref('')
const loading = ref(false)
watch(open, (value) => {
  if (value) {
    name.value = ''
    error.value = ''
  }
})

async function submit() {
  error.value = ''
  if (!name.value.trim()) {
    error.value = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    await $fetch('/api/workspaces', { method: 'POST', body: { name: name.value } })
    open.value = false
    await refresh()
    await navigateTo('/')
    await refreshNuxtData()
    toast.show(t('workspace.created'), 'ok')
  }
  catch (err) {
    const parsed = parse(err)
    error.value = parsed.fields.name ?? parsed.message
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="t('workspace.createTitle')"
  >
    <form
      id="workspace-create"
      class="flex flex-col gap-3"
      novalidate
      @submit.prevent="submit"
    >
      <p class="text-sm text-muted">
        {{ t('workspace.createIntro') }}
      </p>
      <UiField
        :label="t('workspace.name')"
        :error="error"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="name"
            :placeholder="t('workspace.namePlaceholder')"
            :invalid="invalid"
            :aria-describedby="describedBy"
            autofocus
          />
        </template>
      </UiField>
    </form>
    <template #footer>
      <UiButton @click="open = false">
        {{ t('common.cancel') }}
      </UiButton>
      <UiButton
        type="submit"
        form="workspace-create"
        variant="primary"
        :loading="loading"
      >
        {{ t('workspace.create') }}
      </UiButton>
    </template>
  </UiModal>
</template>
