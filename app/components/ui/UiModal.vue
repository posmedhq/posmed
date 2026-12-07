<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Centered dialog. On mobile it sticks to the bottom so it's within thumb reach.
const open = defineModel<boolean>('open', { default: false })
withDefaults(defineProps<{ title: string, wide?: boolean }>(), { wide: false })
const { t } = useI18n()

const panel = ref<HTMLElement>()
const titleId = useId()
const { onKeydown } = useFocusTrap(panel, open)
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
      enter-active-class="transition duration-150"
      leave-active-class="transition duration-100"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-40 flex items-end justify-center bg-overlay p-4 sm:items-center"
        @click.self="open = false"
        @keydown="onKeydown"
      >
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          class="max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-card border border-line bg-surface p-5 shadow-card"
          :class="wide ? 'max-w-2xl' : 'max-w-md'"
        >
          <div class="mb-3 flex items-start justify-between gap-3">
            <h2 :id="titleId">
              {{ title }}
            </h2>
            <button
              type="button"
              class="-m-1 rounded p-1 text-muted hover:text-fg"
              :aria-label="t('common.close')"
              @click="open = false"
            >
              <Icon
                name="lucide:x"
                class="size-4"
                aria-hidden="true"
              />
            </button>
          </div>
          <div class="text-sm text-muted">
            <slot />
          </div>
          <div
            v-if="$slots.footer"
            class="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
