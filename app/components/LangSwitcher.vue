<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Small button showing the language code, like ID or EN, that opens the full language list.
// No flags, since flags stand for countries, not languages.
withDefaults(defineProps<{ placement?: 'down' | 'up', align?: 'left' | 'right' }>(), { placement: 'down', align: 'right' })
const { locale, locales, setLocale, t } = useI18n()
const { state } = useAuth()

// When signed in, the choice is also saved to the account so it carries over to other devices.
async function choose(code: string) {
  const next = code as typeof locale.value
  await setLocale(next)
  if (state.value?.user && state.value.user.locale !== next) {
    state.value = { ...state.value, user: { ...state.value.user, locale: next as 'id' | 'en' } }
    await $fetch('/api/account/profile', { method: 'PATCH', body: { locale: next } }).catch(() => {})
  }
}

const items = computed(() => locales.value.map(l => ({ key: l.code, label: l.name ?? l.code, checked: l.code === locale.value })))
const current = computed(() => locales.value.find(l => l.code === locale.value))
</script>

<template>
  <UiDropdown
    :label="`${t('language.label')}: ${current?.name ?? locale}`"
    :items="items"
    :placement="placement"
    :align="align"
    size="sm"
    plain
    @select="choose"
  >
    <template #trigger>
      <Icon
        name="lucide:languages"
        class="size-4 text-muted"
        aria-hidden="true"
      />
      <span class="tech font-semibold uppercase">{{ locale }}</span>
    </template>
  </UiDropdown>
</template>
