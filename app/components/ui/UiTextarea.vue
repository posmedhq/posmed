<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
const model = defineModel<string>({ default: '' })
withDefaults(defineProps<{ invalid?: boolean, rows?: number }>(), { rows: 4 })
</script>

<template>
  <textarea
    v-model="model"
    :rows="rows"
    :class="[controlClass(invalid), 'py-2 leading-relaxed']"
    :aria-invalid="invalid || undefined"
  />
</template>
