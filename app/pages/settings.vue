<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Team settings shell: menu on the left, panel for the selected section on the right. Everything here belongs to the
// workspace (called team in the UI). While features.multiWorkspace is off it's one user, one workspace, so there's no
// workspace picker. When the switch is on, a picker on top shows which team is being changed.
// Below 1024 px it works like a phone settings app: /settings is a list of sections, and each section page has a
// back link to that list.
const { t } = useI18n()
const route = useRoute()
const menu = useMenu('settings')
const { workspace, workspaces, switchWorkspace } = useAuth()
const multiWorkspace = computed(() => useAppConfig().posmed.features.multiWorkspace)

const active = (key: string) => route.path === `/settings/${key}`
// Team settings only. Personal pages (Data diri, Password, 2FA, sessions) live under /profile.
const groups = computed(() => (['workspace', 'danger'] as const)
  .map(group => ({ group, items: menu.value.filter(i => i.group === group) }))
  .filter(g => g.items.length))

const workspaceItems = computed(() => workspaces.value.map(w => ({
  key: w.id,
  label: w.name,
  icon: 'lucide:building-2',
  checked: w.id === workspace.value?.id,
  hint: t(`workspace.roles.${w.role}`),
})))

const isIndex = computed(() => route.path.replace(/\/$/, '') === '/settings')
const current = computed(() => menu.value.find(i => active(i.key)))

// Switching workspace from here stays on the same settings page.
async function pick(id: string) {
  const path = route.fullPath
  await switchWorkspace(id)
  await navigateTo(path)
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <!-- Phone, inside a section: back to the list, with the section name as the title. -->
    <div
      v-if="!isIndex"
      class="flex flex-col gap-1 lg:hidden"
    >
      <NuxtLink
        to="/settings"
        class="-ml-1 inline-flex items-center gap-0.5 self-start text-sm font-semibold text-accent"
      >
        <Icon
          name="lucide:chevron-left"
          class="size-4"
          aria-hidden="true"
        />
        {{ t('settings.title') }}
      </NuxtLink>
      <h1>{{ current ? t(`settings.sections.${current.key}.nav`) : t('settings.title') }}</h1>
    </div>
    <h1 :class="!isIndex && 'hidden lg:block'">
      {{ t('settings.title') }}
    </h1>

    <div class="flex flex-col items-start gap-6 lg:flex-row">
      <nav
        :aria-label="t('settings.navLabel')"
        class="w-full min-w-0 flex-col gap-3 lg:flex lg:w-[220px] lg:shrink-0 lg:gap-1"
        :class="isIndex ? 'flex' : 'hidden'"
      >
        <!-- With several workspaces, a picker on top shows which team these settings belong to. -->
        <div
          v-if="multiWorkspace"
          class="flex w-full flex-col gap-1.5 px-1 pb-1 lg:px-3"
        >
          <p class="text-[11px] font-semibold tracking-[.06em] text-muted uppercase">
            {{ t('settings.groups.workspace') }}
          </p>
          <UiDropdown
            :label="t('settings.pickWorkspace')"
            :items="workspaceItems"
            size="sm"
            class="w-full [&>button]:w-full [&>button]:justify-between"
            @select="pick"
          >
            <template #trigger>
              <span class="flex min-w-0 items-center gap-2">
                <Icon
                  name="lucide:building-2"
                  class="size-4 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <span class="truncate font-semibold">{{ workspace?.name }}</span>
              </span>
            </template>
          </UiDropdown>
        </div>
        <!-- Phone: grouped list rows with a chevron. From 1024 px: a column beside the panel. -->
        <div
          v-for="g in groups"
          :key="g.group"
          class="overflow-hidden rounded-card border border-line bg-surface shadow-card lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none"
          :class="g.group === 'danger' && 'lg:mt-3'"
        >
          <NuxtLink
            v-for="item in g.items"
            :key="item.key"
            :to="`/settings/${item.key}`"
            class="flex items-center gap-3 border-b border-line px-4 py-3.5 text-sm font-medium transition-colors last:border-b-0 lg:mb-0.5 lg:gap-2.5 lg:rounded-[10px] lg:border lg:px-3 lg:py-2 lg:last:border-b"
            :class="[
              active(item.key)
                ? 'lg:border-line lg:bg-surface lg:font-semibold lg:text-accent lg:shadow-[var(--shadow),inset_3px_0_0_var(--accent)]'
                : 'lg:border-transparent lg:hover:border-line lg:hover:bg-surface lg:hover:text-fg',
              item.danger ? 'text-bad' : (active(item.key) ? 'text-fg' : 'text-fg lg:text-muted'),
            ]"
            :aria-current="active(item.key) ? 'page' : undefined"
          >
            <Icon
              :name="item.icon"
              class="size-[18px] shrink-0"
              aria-hidden="true"
            />
            <span class="flex-1">{{ t(`settings.sections.${item.key}.nav`) }}</span>
            <Icon
              name="lucide:chevron-right"
              class="size-4 shrink-0 text-muted lg:hidden"
              aria-hidden="true"
            />
          </NuxtLink>
        </div>
      </nav>
      <div
        class="w-full min-w-0 flex-1"
        :class="isIndex && 'hidden lg:block'"
      >
        <NuxtPage />
      </div>
    </div>
  </div>
</template>
