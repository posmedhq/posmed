<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Line under the sign-in form. CE has no public sign-up, accounts come from invites. The cloud layer replaces this
// component with a link to its sign-up page.
const { t } = useI18n()
</script>

<template>
  <p class="text-center text-sm text-muted">
    {{ t('auth.noAccountCe') }}
  </p>
</template>
