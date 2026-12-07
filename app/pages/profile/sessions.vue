<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Devices signed in to this account, each can be signed out.
const { t } = useI18n()
useHead({ title: t('settings.sections.sessions.title') })
</script>

<template>
  <SettingsSessions />
</template>
