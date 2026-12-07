<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Legal links, used in the app footer and on the Masuk page. The addresses come from app config (posmed.legal) in the
// reader's language, and a link without an address isn't shown. They open outside the app, signed in or not.
// linkClass sets the hover color, since the footer has a light background and the login panel a dark one.
withDefaults(defineProps<{ linkClass?: string }>(), { linkClass: 'hover:text-fg' })
const { t, locale } = useI18n()
const config = useAppConfig().posmed.legal
const legal = computed(() => (['privacy', 'terms'] as const)
  .map(key => ({ key, to: (locale.value === 'en' ? config[key].en || config[key].id : config[key].id || config[key].en) }))
  .filter(item => item.to))
</script>

<template>
  <nav
    v-if="legal.length"
    :aria-label="t('footer.legal')"
    class="flex items-center gap-2"
  >
    <template
      v-for="(item, i) in legal"
      :key="item.key"
    >
      <span
        v-if="i > 0"
        aria-hidden="true"
      >·</span>
      <a
        :href="item.to"
        target="_blank"
        rel="noopener"
        class="rounded hover:underline"
        :class="linkClass"
      >
        {{ t(`footer.${item.key}`) }}
      </a>
    </template>
  </nav>
</template>
