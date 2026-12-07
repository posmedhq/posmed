<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Settings panel header (title, short description, buttons on the right) and its content box.
// workspaceScope marks panels that only apply to the active workspace. The label only shows when
// features.multiWorkspace is on, since while it's off it's one user, one workspace.
defineProps<{ title: string, sub?: string, danger?: boolean, workspaceScope?: boolean }>()
const { t } = useI18n()
const { workspace } = useAuth()
const multiWorkspace = computed(() => useAppConfig().posmed.features.multiWorkspace)
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0 max-w-[560px] flex-1">
        <h2
          class="mb-0.5"
          :class="danger && 'text-bad'"
        >
          {{ title }}
        </h2>
        <p
          v-if="sub"
          class="text-[13px] text-muted sm:truncate"
        >
          {{ sub }}
        </p>
        <p
          v-if="workspaceScope && workspace && multiWorkspace"
          class="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent"
        >
          <Icon
            name="lucide:building-2"
            class="size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span class="truncate">{{ t('settings.appliesTo', { name: workspace.name }) }}</span>
        </p>
      </div>
      <slot name="actions" />
    </div>
    <div class="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-4 shadow-card">
      <slot />
    </div>
  </section>
</template>
