<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// publishedAt is optional: a published target whose publish time is still ahead (YouTube publishAt) shows as
// "Menunggu tayang", since the video is on the platform but not public yet.
// held marks a scheduled target of a paused brand, it won't be sent until the brand resumes.
const props = defineProps<{ status: TargetStatus, publishedAt?: number | null, held?: boolean }>()
const { t } = useI18n()
const waiting = computed(() => props.status === 'published' && !!props.publishedAt && props.publishedAt > Date.now())
</script>

<template>
  <UiBadge
    v-if="held && status === 'scheduled'"
    tone="warn"
    :title="t('status.heldHint')"
  >
    <Icon
      name="lucide:circle-pause"
      class="size-3"
      aria-hidden="true"
    />
    {{ t('status.held') }}
  </UiBadge>
  <UiBadge
    v-else
    :tone="waiting ? 'accent' : STATUS_TONE[status]"
  >
    <span
      class="size-1.5 rounded-full bg-current"
      aria-hidden="true"
    />
    {{ waiting ? t('status.awaiting_live') : t(`status.${status}`) }}
  </UiBadge>
</template>
