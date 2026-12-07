<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Password input with a button to show or hide the value.
// Attributes like id, autocomplete, and placeholder go to the input, not the wrapper.
// When disabled the eye button is hidden, since the value can't be changed or viewed anyway.
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
defineProps<{ invalid?: boolean }>()
const { t } = useI18n()
const visible = ref(false)
</script>

<template>
  <div class="relative">
    <input
      v-bind="$attrs"
      v-model="model"
      :type="visible ? 'text' : 'password'"
      :class="[controlClass(invalid), 'h-10 pr-10']"
      :aria-invalid="invalid || undefined"
    >
    <button
      v-if="!$attrs.disabled"
      type="button"
      class="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-fg"
      :aria-label="visible ? t('auth.hidePassword') : t('auth.showPassword')"
      :aria-pressed="visible"
      @click="visible = !visible"
    >
      <Icon
        :name="visible ? 'lucide:eye-off' : 'lucide:eye'"
        class="size-4"
        aria-hidden="true"
      />
    </button>
  </div>
</template>
