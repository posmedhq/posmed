<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Wraps label, hint, and error message. The slot provides the id and aria attributes for the input inside.
const props = defineProps<{
  label: string
  hint?: string
  // Short note behind a question mark icon next to the label, shown on hover or focus.
  tip?: string
  error?: string
  optional?: boolean
}>()

const { t } = useI18n()
const id = useId()
const describedBy = computed(() => [props.tip && `${id}-tip`, props.hint && `${id}-hint`, props.error && `${id}-error`].filter(Boolean).join(' ') || undefined)
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <!-- relative here so the tooltip fits its text but never exceeds the field width, keeping it inside the card. -->
    <div class="relative flex items-center gap-1">
      <label
        :for="id"
        class="text-[13px] font-medium text-fg"
      >
        {{ label }}
        <span
          v-if="optional"
          class="font-normal text-muted"
        >({{ t('common.optional') }})</span>
      </label>
      <span
        v-if="tip"
        class="group inline-flex"
      >
        <button
          type="button"
          class="peer flex size-4 items-center justify-center rounded-full text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="tip"
        >
          <Icon
            name="lucide:circle-help"
            class="size-3.5"
            aria-hidden="true"
          />
        </button>
        <span
          :id="`${id}-tip`"
          role="tooltip"
          class="pointer-events-none invisible absolute top-full left-0 z-30 mt-1 w-max max-w-full rounded-control bg-ink px-2.5 py-1.5 text-xs leading-snug text-white opacity-0 shadow-card transition-opacity peer-focus-visible:visible peer-focus-visible:opacity-100 group-hover:visible group-hover:opacity-100"
        >{{ tip }}</span>
      </span>
    </div>
    <slot
      :id="id"
      :invalid="Boolean(error)"
      :described-by="describedBy"
    />
    <p
      v-if="hint && !error"
      :id="`${id}-hint`"
      class="text-xs text-muted"
    >
      {{ hint }}
    </p>
    <p
      v-if="error"
      :id="`${id}-error`"
      class="flex items-center gap-1 text-xs text-bad"
    >
      <Icon
        name="lucide:circle-alert"
        class="size-3.5"
        aria-hidden="true"
      />
      {{ error }}
    </p>
  </div>
</template>
