<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Right side of the navbar: notification bell and account menu. Split out so other layouts can reuse it,
// e.g. the sidebar menu preview at /dev/menu, with exactly the same behavior.
const { t } = useI18n()
const accountMenu = useMenu('account')
const { user, workspace, workspaces, logout, switchWorkspace } = useAuth()
const createOpen = ref(false)
const multiWorkspace = computed(() => useAppConfig().posmed.features.multiWorkspace)

// Menu contents: workspaces with their role, "Buat workspace", then account and system items.
const accountItems = computed(() => [
  // Workspace list only shows when features.multiWorkspace is on. While it's off, one user has one workspace.
  ...(multiWorkspace.value ? workspaces.value : []).map((w, i) => ({
    key: `ws:${w.id}`,
    label: w.name,
    icon: 'lucide:building-2',
    checked: w.id === workspace.value?.id,
    heading: i === 0 ? t('workspace.title') : undefined,
    hint: t(`workspace.roles.${w.role}`),
  })),
  ...(multiWorkspace.value ? [{ key: 'ws-new', label: t('workspace.create'), icon: 'lucide:plus' }] : []),
  ...accountMenu.value.map((item, i) => ({ key: `go:${item.to}`, label: t(`nav.${item.key}`), icon: item.icon, separator: i === 0 && multiWorkspace.value })),
  { key: 'logout', label: t('nav.logout'), icon: 'lucide:log-out', danger: true, separator: true },
])

// First name only on the button, the full name is in the menu header.
const firstName = computed(() => user.value?.name.split(' ')[0] ?? '')

function onAccount(key: string) {
  if (key.startsWith('ws:')) switchWorkspace(key.slice(3))
  else if (key === 'ws-new') createOpen.value = true
  else if (key.startsWith('go:')) navigateTo(key.slice(3))
  else if (key === 'logout') logout()
}
</script>

<template>
  <div class="flex items-center gap-2">
    <AppNotificationBell />
    <UiDropdown
      :label="t('nav.account')"
      :items="accountItems"
      align="right"
      bare
      @select="onAccount"
    >
      <template #trigger>
        <UiAvatar
          :name="user?.name ?? 'Posmed'"
          :src="user?.avatarUrl ?? undefined"
          fallback="posmed"
        />
        <span class="hidden min-w-0 flex-col text-left leading-tight lg:flex">
          <span class="max-w-36 truncate text-[13px] font-semibold text-fg">{{ firstName }}</span>
          <span
            v-if="workspace && multiWorkspace"
            class="max-w-36 truncate text-[11px] font-normal text-muted"
          >{{ workspace.name }}</span>
        </span>
        <Icon
          name="lucide:chevron-down"
          class="hidden size-3.5 text-muted lg:block"
          aria-hidden="true"
        />
      </template>
      <template #header>
        <div class="mb-1 border-b border-line px-3 pt-2 pb-2.5">
          <p class="truncate text-[13px] font-semibold">
            {{ user?.name }}
          </p>
          <p class="truncate text-xs text-muted">
            {{ user?.email }}
          </p>
        </div>
      </template>
    </UiDropdown>
    <AppWorkspaceCreate
      v-if="multiWorkspace"
      v-model:open="createOpen"
    />
  </div>
</template>
