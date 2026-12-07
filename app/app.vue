<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const { locale, t } = useI18n()
useHead({
  htmlAttrs: { lang: locale },
  titleTemplate: title => (title ? `${title} · Posmed` : `Posmed · ${t('app.tagline')}`),
  link: [{ rel: 'icon', type: 'image/png', href: '/logo.png' }],
})
</script>

<template>
  <!-- Pages wait for their data before switching, this bar shows the click was taken. -->
  <NuxtLoadingIndicator
    color="var(--accent)"
    :height="2"
    :throttle="100"
  />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <UiToastHost />
</template>
