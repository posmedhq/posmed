<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Settings sections that aren't built yet. Title and description are ready, the content comes later.
const { t } = useI18n()
const route = useRoute()
const key = computed(() => String(route.params.section))
const menu = useMenu('settings')
const item = computed(() => menu.value.find(i => i.key === key.value && !i.ready))
if (!item.value) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
useHead({ title: () => t(`settings.sections.${key.value}.title`) })
</script>

<template>
  <AppSettingsPanel
    :title="t(`settings.sections.${key}.title`)"
    :sub="t(`settings.sections.${key}.sub`)"
    :danger="item?.danger"
    :workspace-scope="item?.group === 'workspace'"
  >
    <UiEmpty
      :icon="item?.icon"
      :title="t('settings.comingTitle')"
      :description="t('settings.comingBody')"
    />
  </AppSettingsPanel>
</template>
