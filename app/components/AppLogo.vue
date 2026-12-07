<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
withDefaults(defineProps<{ size?: number, withName?: boolean }>(), { size: 32, withName: true })
</script>

<template>
  <span class="inline-flex items-center gap-2.5 font-bold">
    <img
      src="/logo.png"
      alt=""
      :width="size"
      :height="size"
      class="rounded-[9px]"
    >
    <span
      v-if="withName"
      class="text-lg"
    >Posmed</span>
  </span>
</template>
