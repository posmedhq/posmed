<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// A single notification row, used in the bell and on the Notifikasi page.
const props = defineProps<{ n: NotificationItem, time: string }>()
defineEmits<{ open: [n: NotificationItem] }>()
const { t, locale } = useI18n()
const { workspace } = useAuth()
const meta = computed(() => NOTIFICATION_META[props.n.event])
const TONE_TEXT = { ok: 'text-ok', bad: 'text-bad', warn: 'text-warn', accent: 'text-accent' } as const
const TONE_BG = { ok: 'bg-ok-bg text-ok', bad: 'bg-bad-bg text-bad', warn: 'bg-warn-bg text-warn', accent: 'bg-accent-soft text-accent' } as const

const body = computed(() => {
  const d = props.n.data
  if (props.n.event === 'storage_full') return t('notifications.storageUsed', { used: d.usedMb ?? 0, limit: d.limitMb ?? 0 })
  // Reconnect-account notices aren't tied to a video, so the account name is enough.
  const parts = props.n.event === 'reauth_required' ? [d.channel ?? d.brand] : [d.title || t('videos.untitled'), d.channel ?? d.brand]
  // Token expiry reminders mention the deadline.
  if (props.n.event === 'reauth_required' && d.deadline) parts.push(t('channels.reauthBy', { when: formatWhen(d.deadline, workspace.value?.timezone ?? 'Asia/Jakarta', locale.value) }))
  if (props.n.event === 'awaiting_manual' && d.reminder) parts.unshift(t('notifications.reminder'))
  if (props.n.event === 'ingested' && d.targets !== undefined) parts.push(t('notifications.targets', { n: d.targets }, d.targets))
  return parts.filter(Boolean).join(' · ')
})
</script>

<template>
  <NuxtLink
    :to="notificationLink(n)"
    class="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-box"
    :class="!n.read && 'bg-accent-soft/50'"
    @click="$emit('open', n)"
  >
    <UiPlatformChip
      v-if="n.data.platform"
      :platform="n.data.platform"
      compact
      class="mt-0.5 shrink-0"
    />
    <span
      v-else
      class="mt-0.5 inline-flex size-[22px] shrink-0 items-center justify-center rounded-full"
      :class="TONE_BG[meta.tone]"
    >
      <Icon
        :name="meta.icon"
        class="size-3.5"
        aria-hidden="true"
      />
    </span>
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span
        class="text-[13px] font-semibold"
        :class="['failed', 'reauth_required'].includes(n.event) ? TONE_TEXT.bad : 'text-fg'"
      >{{ t(`notifications.events.${n.event}`) }}</span>
      <span class="line-clamp-2 text-xs text-muted">{{ body }}</span>
      <span
        v-if="n.event === 'failed' && n.data.error"
        class="line-clamp-2 text-xs text-bad"
      >{{ n.data.error }}</span>
    </span>
    <span class="flex shrink-0 flex-col items-end gap-1.5">
      <span class="tech text-[11px] text-muted">{{ time }}</span>
      <span
        v-if="!n.read"
        class="size-2 rounded-full bg-accent"
        :aria-label="t('notifications.unread')"
      />
    </span>
  </NuxtLink>
</template>
