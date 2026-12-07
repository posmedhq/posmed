<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Toasts at the top right, below the navbar. Full width at the top on mobile.
const { toasts, dismiss } = useToast()
const { t } = useI18n()
const icon = { info: 'lucide:info', ok: 'lucide:circle-check', bad: 'lucide:circle-x' } as const
const iconColor = { info: 'text-accent', ok: 'text-ok', bad: 'text-bad' } as const
</script>

<template>
  <div
    aria-live="polite"
    class="pointer-events-none fixed inset-x-0 top-[calc(64px+env(safe-area-inset-top))] z-50 flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end md:right-8"
  >
    <TransitionGroup
      enter-from-class="-translate-y-2 opacity-0 sm:translate-x-4 sm:translate-y-0"
      leave-to-class="opacity-0"
      enter-active-class="transition duration-200"
      leave-active-class="transition duration-150"
    >
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] text-fg shadow-card"
      >
        <Icon
          :name="icon[toast.tone]"
          class="size-5 shrink-0"
          :class="iconColor[toast.tone]"
          aria-hidden="true"
        />
        <span class="flex-1">{{ toast.text }}</span>
        <button
          type="button"
          class="-m-1 rounded p-1 text-muted hover:text-fg"
          :aria-label="t('common.dismiss')"
          @click="dismiss(toast.id)"
        >
          <Icon
            name="lucide:x"
            class="size-4"
            aria-hidden="true"
          />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
