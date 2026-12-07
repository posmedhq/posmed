<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Two-step verification with an authenticator app and backup codes.
const { t } = useI18n()
useHead({ title: t('settings.twoFactor.title') })
</script>

<template>
  <SettingsTwoFactor />
</template>
