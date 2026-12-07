<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Bell in the top bar: unread count and a few latest notifications. Refreshed every minute while the tab is
// visible, and on every route change.
const { t, locale } = useI18n()
const route = useRoute()
const { state, refresh, markRead } = useNotifications()
const open = ref(false)
const root = ref<HTMLElement>()
const button = ref<HTMLButtonElement>()
const panelId = useId()

const label = computed(() => state.value.unread
  ? t('notifications.bellUnread', { n: state.value.unread }, state.value.unread)
  : t('nav.notifications'))
const badge = computed(() => state.value.unread > 9 ? '9+' : String(state.value.unread))
const time = (ms: number) => notificationTime(ms, locale.value, t('notifications.yesterday'))

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  refresh()
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') refresh()
  }, 60_000)
  document.addEventListener('pointerdown', onOutside)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('pointerdown', onOutside)
})
watch(() => route.fullPath, () => {
  open.value = false
  refresh()
})

function onOutside(e: PointerEvent) {
  if (open.value && !root.value?.contains(e.target as Node)) open.value = false
}
function toggle() {
  open.value = !open.value
  if (open.value) refresh()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) {
    open.value = false
    button.value?.focus()
  }
}
function onOpen(n: NotificationItem) {
  open.value = false
  if (!n.read) markRead([n.id])
}
</script>

<template>
  <div
    ref="root"
    class="relative"
    @keydown="onKey"
  >
    <button
      ref="button"
      type="button"
      class="relative inline-flex size-9 items-center justify-center rounded-control text-muted hover:bg-box hover:text-fg"
      :aria-label="label"
      aria-haspopup="true"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="toggle"
    >
      <Icon
        name="lucide:bell"
        class="size-5"
        aria-hidden="true"
      />
      <span
        v-if="state.unread"
        class="absolute top-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-bad px-1 text-[10px] leading-none font-bold text-white"
        aria-hidden="true"
      >{{ badge }}</span>
    </button>
    <div
      v-if="open"
      :id="panelId"
      class="fixed inset-x-3 top-14 z-40 flex flex-col md:absolute md:inset-x-auto md:top-11 md:right-0 md:w-[380px] overflow-hidden rounded-card border border-line bg-surface shadow-lg"
      role="dialog"
      :aria-label="t('nav.notifications')"
    >
      <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <b class="text-sm">{{ t('nav.notifications') }}</b>
        <button
          v-if="state.unread"
          type="button"
          class="text-xs font-medium text-accent hover:underline"
          @click="markRead()"
        >
          {{ t('notifications.markAll') }}
        </button>
      </div>
      <div
        v-if="!state.items.length"
        class="px-4 py-8 text-center text-[13px] text-muted"
      >
        {{ t('notifications.empty') }}
      </div>
      <div
        v-else
        class="max-h-[60vh] divide-y divide-line overflow-y-auto"
      >
        <AppNotificationItem
          v-for="n in state.items"
          :key="n.id"
          :n="n"
          :time="time(n.createdAt)"
          @open="onOpen"
        />
      </div>
      <NuxtLink
        to="/notifications"
        class="border-t border-line px-4 py-2.5 text-center text-[13px] font-medium text-accent hover:bg-box"
        @click="open = false"
      >
        {{ t('notifications.seeAll') }}
      </NuxtLink>
    </div>
  </div>
</template>
