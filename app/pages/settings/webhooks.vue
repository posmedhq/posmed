<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Pengaturan › Webhook: outgoing webhooks, owner only.
const { t } = useI18n()
useHead({ title: t('settings.sections.webhooks.title') })
const { workspace } = useAuth()
const owner = computed(() => workspace.value?.role === 'owner')
</script>

<template>
  <SettingsWebhooks v-if="owner" />
  <AppSettingsPanel
    v-else
    :title="t('settings.sections.webhooks.title')"
    :sub="t('settings.sections.webhooks.sub')"
    workspace-scope
  >
    <UiBanner>{{ t('settings.ownerOnly') }}</UiBanner>
  </AppSettingsPanel>
</template>
