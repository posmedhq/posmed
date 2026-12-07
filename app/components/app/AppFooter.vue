<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Footer: copyright and attribution on the left, legal links plus language and theme pickers on the right.
// "Dibuat dengan Posmed" and its link must be kept in CE and modified versions, per the AGPL section 7(b)
// additional terms in the NOTICE file.
const { t } = useI18n()
</script>

<template>
  <footer class="border-t border-line bg-surface">
    <div class="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 text-xs text-muted md:px-8">
      <p class="flex flex-wrap items-center gap-x-2">
        <span>{{ t('app.copyright', { year: new Date().getFullYear() }) }}</span>
        <span aria-hidden="true">·</span>
        <a
          href="https://github.com/posmedhq/posmed"
          target="_blank"
          rel="noopener"
          class="hover:text-fg hover:underline"
        >{{ t('footer.madeWith') }}</a>
      </p>
      <div class="flex flex-wrap items-center gap-x-2 gap-y-2">
        <AppLegalLinks />
        <!-- Language lives in Profil › Data diri, where it's saved to the account for every device. -->
        <span
          class="hidden text-muted sm:inline"
          aria-hidden="true"
        >·</span>
        <ThemeSwitcher />
      </div>
    </div>
  </footer>
</template>
