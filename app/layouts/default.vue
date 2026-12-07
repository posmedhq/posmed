<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// App shell: full-height sidebar on the left, top bar above the content, footer below it.
// Content uses the full width next to the sidebar, not centered. On mobile the sidebar becomes the bottom bar.
// Pages with meta.narrow keep a centered column, and the layout banner follows that width.
const route = useRoute()
</script>

<template>
  <div class="flex min-h-dvh">
    <AppSidebar />
    <div class="flex min-w-0 flex-1 flex-col">
      <AppTopbar />
      <main class="flex w-full min-w-0 flex-1 flex-col gap-5 px-4 py-6 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-8 md:pb-8">
        <AppAdminBanner :class="route.meta.narrow ? 'mx-auto w-full max-w-3xl' : ''" />
        <AppVerifyEmailBanner :class="route.meta.narrow ? 'mx-auto w-full max-w-3xl' : ''" />
        <slot />
      </main>
      <AppFooter class="mb-[calc(64px+env(safe-area-inset-bottom))] md:mb-0" />
    </div>
    <AppBottomBar />
  </div>
</template>
