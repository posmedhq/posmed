<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import { NuxtLink } from '#components'

const props = withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  type?: 'button' | 'submit' | 'reset'
  to?: string
  icon?: string
  // Extra classes for the icon, e.g. a brand color like text-yt.
  iconClass?: string
  loading?: boolean
  disabled?: boolean
  block?: boolean
}>(), { variant: 'secondary', size: 'md', type: 'button' })

// Icon-only buttons are square, the label padding would leave them wide and spaced apart.
const slots = useSlots()
const iconOnly = computed(() => !slots.default)

const classes = computed(() => [
  'inline-flex items-center justify-center gap-2 rounded-control border font-medium whitespace-nowrap select-none transition-colors',
  'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
  props.size === 'sm' ? 'h-8 text-[13px]' : 'h-10 text-sm',
  iconOnly.value ? (props.size === 'sm' ? 'w-8' : 'w-10') : props.size === 'sm' ? 'px-3' : 'px-4',
  props.block && 'w-full',
  {
    primary: 'border-accent bg-accent text-accent-fg font-semibold hover:brightness-110',
    secondary: 'border-line bg-surface text-fg hover:border-muted',
    ghost: 'border-transparent bg-transparent text-fg hover:bg-box',
    danger: 'border-bad bg-surface text-bad hover:bg-bad-bg',
  }[props.variant],
])

const inactive = computed(() => props.disabled || props.loading)
</script>

<template>
  <NuxtLink
    v-if="to && !inactive"
    :to="to"
    :class="classes"
  >
    <Icon
      v-if="icon"
      :name="icon"
      :class="['size-4', iconClass]"
      aria-hidden="true"
    />
    <slot />
  </NuxtLink>
  <button
    v-else
    :type="type"
    :class="classes"
    :disabled="inactive"
    :aria-busy="loading || undefined"
  >
    <UiSpinner
      v-if="loading"
      size="sm"
    />
    <Icon
      v-else-if="icon"
      :name="icon"
      :class="['size-4', iconClass]"
      aria-hidden="true"
    />
    <slot />
  </button>
</template>
