<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Panel sliding up from the bottom of the screen, for mobile menus like Lainnya in the bottom bar.
const open = defineModel<boolean>('open', { default: false })
defineProps<{ title: string }>()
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
      enter-active-class="transition duration-200"
      leave-active-class="transition duration-150"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-40 flex items-end justify-center bg-overlay"
        @click.self="open = false"
        @keydown="onKeydown"
      >
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          class="w-full max-w-lg rounded-t-[18px] border-t border-line bg-surface px-3 pt-2 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-card"
        >
          <span
            class="mx-auto mb-2 block h-1 w-10 rounded-full bg-line"
            aria-hidden="true"
          />
          <div class="flex items-center justify-between px-2 pb-2">
            <h2
              :id="titleId"
              class="text-base"
            >
              {{ title }}
            </h2>
            <button
              type="button"
              class="rounded p-1.5 text-muted hover:text-fg"
              :aria-label="t('common.close')"
              @click="open = false"
            >
              <Icon
                name="lucide:x"
                class="size-5"
                aria-hidden="true"
              />
            </button>
          </div>
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
