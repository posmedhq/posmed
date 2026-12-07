<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// On phones /settings is the menu list (drawn by the shell). On wider screens the menu sits beside the panel, so
// there's nothing to show here and we open the first section instead.
onMounted(() => {
  if (window.matchMedia('(min-width: 1024px)').matches) navigateTo('/settings/team', { replace: true })
})
</script>

<template>
  <div />
</template>
