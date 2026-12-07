<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Tim: team name, time zone, and members. In the data this is the active workspace.
const { t } = useI18n()
useHead({ title: t('settings.sections.team.title') })
</script>

<template>
  <div class="flex flex-col gap-6">
    <SettingsTeam />
    <SettingsMembers />
  </div>
</template>
