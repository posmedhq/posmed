<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Workspace › Umum: name and time zone of the active workspace. ID and slug are fixed so links and the API don't
// change. Only the workspace owner can edit, editors can only view.
const { t } = useI18n()
const { workspace, refresh } = useAuth()
const { parse } = useApiError()
const toast = useToast()

const name = ref(workspace.value?.name ?? '')
const timezone = ref(workspace.value?.timezone ?? 'Asia/Jakarta')
const zones = computed(() => timezoneOptions(timezone.value))
const owner = computed(() => workspace.value?.role === 'owner')
const fields = ref<Record<string, string>>({})
const error = ref('')
const loading = ref(false)

// Form values follow the active workspace, e.g. after switching workspace from the menu picker.
watch(workspace, (w) => {
  name.value = w?.name ?? ''
  timezone.value = w?.timezone ?? 'Asia/Jakarta'
})

async function copyId() {
  try {
    await navigator.clipboard.writeText(workspace.value?.id ?? '')
    toast.show(t('workspace.idCopied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

async function save() {
  error.value = ''
  fields.value = {}
  if (!name.value.trim()) {
    fields.value.name = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    await $fetch('/api/workspaces/current', { method: 'PATCH', body: { name: name.value, timezone: timezone.value } })
    await refresh()
    toast.show(t('settings.saved'), 'ok')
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
    :title="t('settings.sections.general.title')"
    :sub="t('settings.sections.general.sub')"
    workspace-scope
  >
    <UiBanner v-if="!owner">
      {{ t('settings.ownerOnly') }}
    </UiBanner>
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
      <!-- Name and time zone side by side on wider screens, stacked on a phone. -->
      <div class="grid gap-4 sm:grid-cols-2">
        <UiField
          :label="t('workspace.name')"
          :hint="t('settings.workspaceNameHint')"
          :error="fields.name"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="name"
              :disabled="!owner"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('workspace.timezone')"
          :hint="t('workspace.timezoneHint')"
          :error="fields.timezone"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiSelect
              :id="id"
              v-model="timezone"
              :options="zones"
              :disabled="!owner"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
      </div>
      <UiField
        :label="t('workspace.id')"
        :hint="t('workspace.idHint')"
      >
        <!-- The ID can't be changed. Salin is there because the ID is used in the API. -->
        <template #default="{ id, describedBy }">
          <div class="flex gap-2">
            <UiInput
              :id="id"
              :model-value="workspace?.id"
              class="tech"
              readonly
              :aria-describedby="describedBy"
              @focus="($event.target as HTMLInputElement).select()"
            />
            <UiButton
              icon="lucide:copy"
              @click="copyId"
            >
              {{ t('members.copy') }}
            </UiButton>
          </div>
        </template>
      </UiField>
      <div v-if="owner">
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
