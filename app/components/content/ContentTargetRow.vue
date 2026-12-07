<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import type { TiktokFormSettings } from './ContentTiktokPanel.vue'
// One target in the video details: account, publish time, status, and actions for that status (change time, cancel,
// schedule draft, retry).
// held: the brand is paused, so this target waits even when it's scheduled.
const props = defineProps<{ target: TargetView, timezone: string, held?: boolean }>()
// Counters from the platform, short form like 1,2 rb.
const stats = computed(() => {
  const s = props.target.stats
  if (!s) return ''
  const n = new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 })
  return t('targets.stats', { views: n.format(s.views), likes: n.format(s.likes), comments: n.format(s.comments) })
})
const { horizonDays } = useAuth()
const errorOpen = ref(false)
const dateRange = computed(() => scheduleDateRange(props.timezone, horizonDays.value))
const emit = defineEmits<{ changed: [] }>()
const { t, te, locale } = useI18n()
const publishMessage = usePublishMessage()
const { parse } = useApiError()
const toast = useToast()

const editing = ref(false)
const date = ref('')
const time = ref('')
const busy = ref('')
const editable = computed(() => ['draft', 'scheduled', 'blocked_unverified'].includes(props.target.status))
// YouTube: the video is already uploaded as private with publishAt but isn't live yet. YouTube owns the schedule now,
// so changes and cancellations have to go through YouTube Studio.
const waitingOnPlatform = computed(() => props.target.status === 'published' && !!props.target.publishedAt && props.target.publishedAt > Date.now())
// Where to change or cancel the schedule on the platform: YouTube Studio, or Meta Business Suite for Facebook.
const studio = computed(() => {
  if (props.target.platform === 'youtube') {
    const id = props.target.platformPostUrl?.match(/\/shorts\/([\w-]+)/)?.[1]
    return id ? { url: `https://studio.youtube.com/video/${id}/edit`, name: 'YouTube Studio' } : null
  }
  if (props.target.platform === 'facebook') return { url: 'https://business.facebook.com/latest/content_calendar', name: 'Meta Business Suite' }
  return null
})
// TikTok drafts go through the TikTok panel first, since Direct Post needs a privacy level chosen by the user.
const tiktokOpen = ref(false)
const tiktok = ref<TiktokFormSettings>({ privacy: '', allowComment: false, allowDuet: false, allowStitch: false, disclose: false, brandOrganic: false, brandContent: false })
const tiktokMode = ref<'direct' | 'inbox' | null>(null)
const tiktokBlocked = ref('')
const tiktokError = ref('')
function scheduleClick() {
  if (props.target.platform === 'tiktok' && props.target.channel) tiktokOpen.value = !tiktokOpen.value
  else act('schedule')
}
function scheduleTiktok() {
  tiktokError.value = ''
  if (tiktokMode.value === 'direct') {
    if (!tiktok.value.privacy) tiktokError.value = t('tiktok.privacyRequired')
    else if (tiktok.value.disclose && !tiktok.value.brandOrganic && !tiktok.value.brandContent) tiktokError.value = t('tiktok.discloseRequired')
    if (tiktokError.value) return
  }
  const s = tiktok.value
  return act('schedule', tiktokMode.value === 'direct'
    ? { tiktok: { privacy: s.privacy, allowComment: s.allowComment, allowDuet: s.allowDuet, allowStitch: s.allowStitch, brandOrganic: s.disclose && s.brandOrganic, brandContent: s.disclose && s.brandContent } }
    : undefined)
}
const platformName = computed(() => t(`platform.${props.target.platform}`))

function startEdit() {
  const p = zonedParts(props.target.scheduledAt, props.timezone)
  date.value = p.date
  time.value = p.time
  editing.value = true
}

const clashText = useClashText()
async function act(action: 'cancel' | 'retry' | 'schedule' | 'reschedule' | 'confirm', body?: Record<string, unknown>) {
  busy.value = action
  try {
    if (action === 'reschedule') {
      const res = await $fetch<{ clash: ClashInfo | null }>(`/api/targets/${props.target.id}` as string, { method: 'PATCH', body: { scheduledAt: zonedToMs(date.value, time.value, props.timezone) } })
      editing.value = false
      if (res.clash) toast.show(clashText.long(res.clash, props.timezone), 'info', 9000)
    }
    else {
      await $fetch(`/api/targets/${props.target.id}/${action}` as string, { method: 'POST', ...(body ? { body } : {}) })
      tiktokOpen.value = false
    }
    toast.show(t(`targets.done.${action}`), 'ok')
    emit('changed')
  }
  catch (err) {
    // Drafts without text are rejected on scheduling. The message says what needs filling in.
    const parsed = parse(err)
    toast.show(parsed.fields.title ? t('videos.needTitle') : parsed.fields.text ? t('videos.needCaption') : parsed.message, 'bad')
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <li class="flex flex-col gap-2 p-4">
    <div class="flex flex-wrap items-center gap-3">
      <UiPlatformChip
        :platform="target.platform"
        compact
      />
      <span
        v-if="target.format === 'story'"
        class="rounded-full bg-accent-soft px-1.5 text-[10.5px] font-semibold text-accent"
      >{{ t('story.story') }}</span>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-sm font-medium">{{ target.channel?.displayName ?? t('targets.channelGone') }}</span>
        <span class="tech truncate text-xs text-muted">{{ formatWhen(target.scheduledAt, timezone, locale) }}</span>
        <span
          v-if="stats"
          class="tech truncate text-xs text-muted"
          :title="target.statsAt ? t('targets.statsTitle', { when: relativeTime(target.statsAt, locale) }) : undefined"
        >{{ stats }}</span>
      </span>
      <UiStatusChip
        :status="target.status"
        :published-at="target.publishedAt"
        :held="held"
      />
      <div class="flex flex-wrap gap-2">
        <UiButton
          v-if="target.platformPostUrl"
          size="sm"
          :to="target.platformPostUrl"
          target="_blank"
          icon="lucide:external-link"
        >
          {{ t('targets.open') }}
        </UiButton>
        <UiButton
          v-if="editable && !editing"
          size="sm"
          icon="lucide:clock"
          @click="startEdit"
        >
          {{ t('targets.changeTime') }}
        </UiButton>
        <UiButton
          v-if="target.status === 'draft'"
          size="sm"
          variant="primary"
          :loading="busy === 'schedule' && !tiktokOpen"
          @click="scheduleClick"
        >
          {{ t('targets.schedule') }}
        </UiButton>
        <UiButton
          v-if="target.status === 'awaiting_manual'"
          size="sm"
          variant="primary"
          icon="lucide:check"
          :loading="busy === 'confirm'"
          @click="act('confirm')"
        >
          {{ t('targets.confirm') }}
        </UiButton>
        <UiButton
          v-if="target.status === 'failed' || target.status === 'expired'"
          size="sm"
          variant="primary"
          icon="lucide:rotate-ccw"
          :loading="busy === 'retry'"
          @click="act('retry')"
        >
          {{ target.status === 'expired' ? t('targets.resend') : t('targets.retry') }}
        </UiButton>
        <UiButton
          v-if="editable"
          size="sm"
          variant="ghost"
          :loading="busy === 'cancel'"
          @click="act('cancel')"
        >
          {{ t('targets.cancel') }}
        </UiButton>
      </div>
    </div>
    <div
      v-if="target.status === 'awaiting_manual'"
      class="flex items-start gap-2 rounded-control border border-line bg-warn-bg/60 px-3 py-2 text-xs"
    >
      <Icon
        name="lucide:inbox"
        class="mt-px size-3.5 shrink-0 text-warn"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1">
        {{ t('targets.inboxHint') }}
        <template v-if="target.expiresAt">
          {{ t('targets.inboxExpires', { when: formatWhen(target.expiresAt, timezone, locale) }) }}
        </template>
      </span>
    </div>
    <div
      v-if="waitingOnPlatform"
      class="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-control border border-line bg-accent-soft/60 px-3 py-2 text-xs"
    >
      <Icon
        name="lucide:clock"
        class="mt-px size-3.5 shrink-0 text-accent"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1">
        <span class="font-medium">{{ t('targets.goesLive', { platform: platformName, when: formatWhen(target.publishedAt!, timezone, locale) }) }}</span>
        {{ t('targets.goesLiveHint', { platform: platformName, studio: studio?.name ?? platformName }) }}
      </span>
      <a
        v-if="studio"
        :href="studio.url"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1 font-medium text-accent hover:underline"
      >
        {{ t('targets.openStudio', { studio: studio.name }) }}
        <Icon
          name="lucide:external-link"
          class="size-3"
          aria-hidden="true"
        />
      </a>
    </div>
    <p
      v-if="target.warning"
      class="flex items-start gap-1.5 text-xs text-warn"
    >
      <Icon
        name="lucide:triangle-alert"
        class="mt-px size-3.5 shrink-0"
        aria-hidden="true"
      />
      <span>{{ publishMessage(target.warningCode, target.warning) }}</span>
    </p>
    <p
      v-if="target.lastError && target.status !== 'published'"
      class="text-xs"
      :class="target.status === 'failed' ? 'text-bad' : 'text-muted'"
    >
      {{ target.status === 'publishing' ? t('targets.retrying', { n: target.attempts }) : '' }}
      <span :class="te(`publishErrors.${target.lastErrorCode}`) ? '' : 'tech break-all'">{{ publishMessage(target.lastErrorCode, target.lastError) }}</span>
      <button
        type="button"
        class="ml-1 font-medium text-accent hover:underline"
        @click="errorOpen = true"
      >
        {{ t('errorDetail.open') }}
      </button>
    </p>
    <ContentErrorModal
      v-if="target.lastError"
      v-model:open="errorOpen"
      :target="target"
      :timezone="timezone"
    />
    <form
      v-if="tiktokOpen && target.channel"
      class="flex flex-col gap-3"
      @submit.prevent="scheduleTiktok"
    >
      <ContentTiktokPanel
        v-model="tiktok"
        v-model:mode="tiktokMode"
        v-model:blocked="tiktokBlocked"
        :channels="[target.channel]"
        :duration-sec="null"
        :error="tiktokError"
        :video-src="`/api/contents/${target.contentId}/video`"
      />
      <div class="flex gap-2">
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :loading="busy === 'schedule'"
          :disabled="!!tiktokBlocked"
          :title="tiktokBlocked || undefined"
        >
          {{ t('targets.schedule') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          @click="tiktokOpen = false"
        >
          {{ t('common.cancel') }}
        </UiButton>
      </div>
    </form>
    <form
      v-if="editing"
      class="flex flex-wrap items-end gap-2"
      @submit.prevent="act('reschedule')"
    >
      <div class="w-40">
        <UiInput
          v-model="date"
          type="date"
          :min="dateRange.min"
          :max="dateRange.max"
          size="sm"
          :aria-label="t('create.date')"
        />
      </div>
      <div class="w-32">
        <UiTimeInput
          v-model="time"
          size="sm"
          class="tech"
          :aria-label="t('targets.time')"
        />
      </div>
      <UiButton
        size="sm"
        type="submit"
        variant="primary"
        :loading="busy === 'reschedule'"
      >
        {{ t('common.save') }}
      </UiButton>
      <UiButton
        size="sm"
        variant="ghost"
        @click="editing = false"
      >
        {{ t('common.cancel') }}
      </UiButton>
      <span class="text-xs text-muted">{{ timezone }}</span>
    </form>
  </li>
</template>
