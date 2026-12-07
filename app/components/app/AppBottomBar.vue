<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Mobile bottom bar: Beranda, Jadwal, Buat in the middle, Video, and Lainnya which opens the menu panel.
// The component catalog uses fixed=false so the bar renders inside its frame instead of sticking to the screen bottom.
const props = withDefaults(defineProps<{ fixed?: boolean, activePath?: string }>(), { fixed: true })
const { t } = useI18n()
const route = useRoute()
const { isActive } = useNavActive(() => props.activePath)
const { workspace, workspaces, logout, switchWorkspace } = useAuth()
const createOpen = ref(false)
const multiWorkspace = computed(() => useAppConfig().posmed.features.multiWorkspace)

const moreOpen = ref(false)
const bottomMenu = useMenu('bottom')
const moreMenu = useMenu('more')
const moreActive = computed(() => moreMenu.value.some(item => isActive(item.to!)))
watch(() => route.fullPath, () => {
  moreOpen.value = false
})
</script>

<template>
  <nav
    :aria-label="t('nav.main')"
    class="flex border-t border-line bg-surface"
    :class="fixed ? 'fixed inset-x-0 bottom-0 z-20 pb-[env(safe-area-inset-bottom)] md:hidden' : 'relative w-full'"
  >
    <NuxtLink
      v-for="item in bottomMenu"
      :key="item.key"
      :to="item.to!"
      class="flex min-w-0 flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium"
      :class="isActive(item.to!) && !item.fab ? 'text-accent' : 'text-muted'"
      :aria-current="isActive(item.to!) ? 'page' : undefined"
    >
      <span
        v-if="item.fab"
        class="-mt-7 inline-flex size-14 items-center justify-center rounded-full bg-accent text-accent-fg shadow-[0_6px_16px_rgba(11,122,107,.35)] ring-4 ring-surface"
      >
        <Icon
          :name="item.icon"
          class="size-6"
          aria-hidden="true"
        />
      </span>
      <Icon
        v-else
        :name="item.icon"
        class="size-[22px]"
        aria-hidden="true"
      />
      <span class="truncate">{{ t(`nav.${item.key}`) }}</span>
    </NuxtLink>
    <button
      type="button"
      class="flex min-w-0 flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium"
      :class="moreActive || moreOpen ? 'text-accent' : 'text-muted'"
      aria-haspopup="dialog"
      :aria-expanded="moreOpen"
      @click="moreOpen = true"
    >
      <Icon
        name="lucide:menu"
        class="size-[22px]"
        aria-hidden="true"
      />
      <span class="truncate">{{ t('nav.more') }}</span>
    </button>
  </nav>

  <UiSheet
    v-model:open="moreOpen"
    :title="t('nav.more')"
  >
    <nav :aria-label="t('nav.more')">
      <template v-if="multiWorkspace">
        <p class="px-3 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
          {{ t('workspace.title') }}
        </p>
        <button
          v-for="w in workspaces"
          :key="w.id"
          type="button"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px]"
          :class="w.id === workspace?.id ? 'bg-accent-soft font-semibold text-accent' : 'text-fg hover:bg-bg'"
          :aria-pressed="w.id === workspace?.id"
          @click="moreOpen = false; switchWorkspace(w.id)"
        >
          <Icon
            name="lucide:building-2"
            class="size-5"
            :class="w.id === workspace?.id ? 'text-accent' : 'text-muted'"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate">{{ w.name }}</span>
          <Icon
            v-if="w.id === workspace?.id"
            name="lucide:check"
            class="size-5 text-accent"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="multiWorkspace"
          type="button"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] text-fg hover:bg-bg"
          @click="moreOpen = false; createOpen = true"
        >
          <Icon
            name="lucide:plus"
            class="size-5 text-muted"
            aria-hidden="true"
          />
          {{ t('workspace.create') }}
        </button>
        <div class="my-2 border-t border-line" />
      </template>
      <NuxtLink
        v-for="item in moreMenu"
        :key="item.key"
        :to="item.to!"
        class="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px]"
        :class="isActive(item.to!) ? 'bg-accent-soft font-semibold text-accent' : 'text-fg hover:bg-bg'"
        :aria-current="isActive(item.to!) ? 'page' : undefined"
      >
        <Icon
          :name="item.icon"
          class="size-5"
          :class="isActive(item.to!) ? 'text-accent' : 'text-muted'"
          aria-hidden="true"
        />
        {{ t(`nav.${item.key}`) }}
      </NuxtLink>
      <div class="my-2 border-t border-line" />
      <!-- Language lives in Profil › Data diri. -->
      <div class="flex items-center px-3 py-2">
        <ThemeSwitcher />
      </div>
      <button
        type="button"
        class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-bad hover:bg-bad-bg"
        @click="logout"
      >
        <Icon
          name="lucide:log-out"
          class="size-5"
          aria-hidden="true"
        />
        {{ t('nav.logout') }}
      </button>
    </nav>
  </UiSheet>
  <AppWorkspaceCreate
    v-if="multiWorkspace"
    v-model:open="createOpen"
  />
</template>
