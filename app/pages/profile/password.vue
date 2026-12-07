<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Change the password.
const { t } = useI18n()
useHead({ title: t('settings.sections.password.title') })
</script>

<template>
  <SettingsPassword />
</template>
