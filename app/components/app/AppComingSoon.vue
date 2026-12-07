<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Placeholder for menu pages not built yet, so main navigation never lands on a 404. Content comes in its phase.
const props = defineProps<{ title: string, icon: string }>()
const { t } = useI18n()
useHead({ title: () => props.title })
</script>

<template>
  <div class="flex flex-col gap-5">
    <h1>{{ title }}</h1>
    <UiCard>
      <UiEmpty
        :icon="icon"
        :title="t('settings.comingTitle')"
        :description="t('settings.comingBody')"
      />
    </UiCard>
  </div>
</template>
