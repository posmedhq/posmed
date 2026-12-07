<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Full screen for Masuk, Daftar, and /setup: promo panel on the left (desktop), form on the right.
const { t } = useI18n()
</script>

<template>
  <div class="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_500px] 2xl:grid-cols-[minmax(0,1fr)_560px]">
    <AppAuthPanel class="hidden lg:block" />

    <main class="flex flex-col bg-surface lg:border-l lg:border-line">
      <div class="flex items-center justify-end gap-1 p-4">
        <LangSwitcher />
        <span
          class="text-muted"
          aria-hidden="true"
        >·</span>
        <ThemeSwitcher />
      </div>
      <div class="flex flex-1 items-start justify-center px-6 pb-10 lg:items-center lg:px-10">
        <div class="w-full max-w-[400px] lg:max-w-[360px] 2xl:max-w-[400px]">
          <div class="mb-8 lg:hidden">
            <AppLogo />
          </div>
          <slot />
        </div>
      </div>
      <!-- On mobile the left panel is hidden, so copyright and legal links move below the form. -->
      <div class="flex items-center justify-between gap-4 border-t border-line px-6 py-4 text-xs text-muted lg:hidden">
        <p>{{ t('app.copyright', { year: new Date().getFullYear() }) }}</p>
        <AppLegalLinks />
      </div>
    </main>
  </div>
</template>
