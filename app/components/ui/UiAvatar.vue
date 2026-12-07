<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Without a photo the avatar shows initials, or the default Posmed avatar (fallback posmed) for users.
const props = withDefaults(defineProps<{ name: string, src?: string, size?: 'sm' | 'md' | 'lg' | 'xl', fallback?: 'initials' | 'posmed' }>(), { size: 'md', fallback: 'initials' })
// A photo that fails to load (deleted, or rejected by the image server) falls back to initials or the default.
const broken = ref(false)
watch(() => props.src, () => {
  broken.value = false
})
const image = computed(() => (!broken.value && props.src) || (props.fallback === 'posmed' ? '/avatar-default.svg' : undefined))
const initials = computed(() => props.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?')
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent font-bold text-accent-fg"
    :class="{ sm: 'size-6 text-[10px]', md: 'size-8 text-xs', lg: 'size-11 text-sm', xl: 'size-16 text-lg' }[size]"
  >
    <img
      v-if="image"
      :src="image"
      :alt="name"
      class="size-full object-cover"
      referrerpolicy="no-referrer"
      @error="broken = true"
    >
    <span
      v-else
      aria-hidden="true"
    >{{ initials }}</span>
    <span
      v-if="!image"
      class="sr-only"
    >{{ name }}</span>
  </span>
</template>
