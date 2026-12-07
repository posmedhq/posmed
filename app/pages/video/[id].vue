<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Video detail: text, per-account targets with their actions, and change history.
const { t, locale } = useI18n()
const route = useRoute()
const id = computed(() => String(route.params.id))
interface EventView { id: string, targetId: string, event: string, source: string, fromJson: string | null, toJson: string | null, createdAt: number }
const { data, refresh, error } = await useFetch<{ content: ContentView, events: EventView[] }>(() => `/api/contents/${id.value}`)
if (error.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
const content = computed(() => data.value?.content ?? null)
const tz = computed(() => content.value?.brand?.timezone ?? 'Asia/Jakarta')
useHead({ title: () => (content.value && contentName(content.value)) || t('nav.videos') })

// Status changes on its own as the worker runs, so refresh every 15 seconds while any target is unfinished.
const active = computed(() => content.value?.targets.some(tg => ['scheduled', 'publishing'].includes(tg.status)))
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    if (active.value) refresh()
  }, 15_000)
})
onBeforeUnmount(() => clearInterval(timer))

// Schedule all drafts at once. Failures (time passed, missing text, TikTok privacy not chosen) are reported, the rest
// still get scheduled.
const { parse } = useApiError()
const toast = useToast()
// Delete the content. The server refuses while any target is being sent.
const removeOpen = ref(false)
const removing = ref(false)
async function remove() {
  removing.value = true
  try {
    await $fetch(`/api/contents/${String(route.params.id)}` as string, { method: 'DELETE' })
    toast.show(t('videos.deleted'), 'ok')
    await navigateTo('/video')
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
    removing.value = false
  }
}
// Free the storage this post uses right away, without waiting for retention. Only once nothing is waiting to post.
const PENDING = ['draft', 'scheduled', 'publishing', 'awaiting_manual', 'blocked_unverified']
const canDeleteMedia = computed(() => !!content.value && !content.value.mediaDeletedAt
  && !content.value.targets.some(tg => PENDING.includes(tg.status)))
const hasFailed = computed(() => content.value?.targets.some(tg => tg.status === 'failed') ?? false)
const mediaOpen = ref(false)
const deletingMedia = ref(false)
async function deleteMedia() {
  deletingMedia.value = true
  try {
    await $fetch(`/api/contents/${String(route.params.id)}/media` as string, { method: 'DELETE' })
    toast.show(t('videos.mediaRemoved'), 'ok')
    mediaOpen.value = false
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    deletingMedia.value = false
  }
}
const drafts = computed(() => content.value?.targets.filter(tg => tg.status === 'draft') ?? [])
const schedulingAll = ref(false)
async function scheduleAll() {
  schedulingAll.value = true
  try {
    const res = await $fetch<{ scheduled: string[], failed: { targetId: string, code: string, fields?: Record<string, string> }[] }>(`/api/contents/${id.value}/schedule` as string, { method: 'POST' })
    if (!res.failed.length) toast.show(t('videos.scheduledAll', { n: res.scheduled.length }), 'ok')
    else {
      const first = res.failed[0]!
      const reason = first.fields?.title ? t('videos.needTitle') : first.fields?.text ? t('videos.needCaption') : t(`apiErrors.${first.code}`, first.code)
      toast.show(t('videos.scheduledSome', { n: res.scheduled.length, failed: res.failed.length, reason }), res.scheduled.length ? 'ok' : 'bad')
    }
  }
  catch (err) {
    const parsed = parse(err)
    toast.show(parsed.fields['tiktok.privacy'] ? t('videos.needTiktokPrivacy') : parsed.message, 'bad')
  }
  finally {
    schedulingAll.value = false
    await refresh()
  }
}

const platformOf = (targetId: string) => content.value?.targets.find(tg => tg.id === targetId)?.platform
function describe(e: EventView) {
  const to = e.toJson ? JSON.parse(e.toJson) as Record<string, unknown> : {}
  if (e.event === 'rescheduled') return t('events.rescheduled', { when: formatWhen(Number(to.scheduledAt), tz.value, locale.value) })
  if (e.event === 'retried') return t('events.retried', { n: Number(to.attempt ?? 1) })
  if (e.event === 'created') return t('events.created')
  if (e.event === 'cancelled') return t('events.cancelled')
  if (e.event === 'edited') return t('events.edited')
  return t('events.status', { status: t(`status.${String(to.status)}`) }) + (to.error ? ` (${String(to.error)})` : '')
}
</script>

<template>
  <div
    v-if="content"
    class="flex flex-col gap-5"
  >
    <nav
      class="text-[13px] text-muted"
      :aria-label="t('brands.breadcrumb')"
    >
      <NuxtLink
        to="/video"
        class="hover:text-fg"
      >{{ t('nav.videos') }}</NuxtLink>
      <span aria-hidden="true"> › </span>
      <span class="text-fg">{{ contentName(content) || t('videos.untitled') }}</span>
    </nav>
    <div class="flex flex-wrap items-center gap-4">
      <UiAvatar
        :name="content.brand?.name ?? '?'"
        :src="content.brand?.logoUrl ?? undefined"
        size="lg"
      />
      <div class="min-w-0 flex-1">
        <h1 class="truncate">
          {{ contentName(content) || t('videos.untitled') }}
        </h1>
        <p class="text-[13px] text-muted">
          {{ content.brand?.name ?? t('videos.noBrand') }} · {{ tz }}<template v-if="content.durationSec">
            · {{ content.durationSec.toFixed(0) }} {{ t('upload.seconds') }}
          </template> · {{ t(`videos.source.${content.source}`) }}
        </p>
      </div>
      <!-- Icon actions sit together, the header's gap is for the avatar and title. -->
      <div class="flex items-center gap-1">
        <UiButton
          v-if="canDeleteMedia"
          variant="ghost"
          icon="lucide:hard-drive"
          :title="t('videos.removeMedia')"
          :aria-label="t('videos.removeMedia')"
          @click="mediaOpen = true"
        />
        <UiButton
          variant="ghost"
          icon="lucide:trash-2"
          :title="t('videos.delete')"
          :aria-label="t('videos.delete')"
          @click="removeOpen = true"
        />
      </div>
    </div>

    <!-- The files were deleted, by retention or by hand. History, thumbnail, and links to the platform post are kept. -->
    <UiBanner
      v-if="content.mediaDeletedAt"
      tone="info"
    >
      {{ t('videos.mediaDeleted', { date: formatWhen(content.mediaDeletedAt, tz, locale) }) }}
    </UiBanner>

    <!-- A paused brand holds its scheduled targets, so say why nothing goes out and where to resume it. -->
    <UiBanner
      v-if="content.brand?.pausedAt && content.targets.some(tg => tg.status === 'scheduled')"
      tone="warn"
    >
      {{ t('videos.brandPaused', { brand: content.brand.name }) }}
      <NuxtLink
        :to="`/brand/${content.brand.id}`"
        class="ml-1 font-semibold underline"
      >{{ t('videos.openBrand') }}</NuxtLink>
    </UiBanner>

    <div class="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div class="flex flex-col gap-5">
        <UiCard :padded="false">
          <div class="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
            <h2 class="mr-auto">
              {{ t('videos.targets') }}
            </h2>
            <UiButton
              v-if="drafts.length"
              size="sm"
              variant="primary"
              icon="lucide:calendar-days"
              :loading="schedulingAll"
              @click="scheduleAll"
            >
              {{ t('videos.scheduleAll', { n: drafts.length }) }}
            </UiButton>
          </div>
          <ul class="divide-y divide-line border-t border-line">
            <ContentTargetRow
              v-for="tg in content.targets"
              :key="tg.id"
              :target="tg"
              :timezone="tz"
              :held="isHeld(tg.status, content.brand)"
              @changed="refresh"
            />
          </ul>
        </UiCard>
        <ContentTextCard
          :content="content"
          @saved="refresh"
        />
      </div>
      <UiCard :title="t('videos.history')">
        <ol class="flex flex-col gap-3">
          <li
            v-for="e in data?.events ?? []"
            :key="e.id"
            class="flex gap-3 text-sm"
          >
            <UiPlatformChip
              v-if="platformOf(e.targetId)"
              :platform="platformOf(e.targetId)!"
              compact
              class="mt-px self-start"
            />
            <span class="flex min-w-0 flex-1 flex-col">
              <span>{{ describe(e) }}</span>
              <span class="tech text-xs text-muted">{{ formatWhen(e.createdAt, tz, locale) }} · {{ t(`events.sources.${e.source}`) }}</span>
            </span>
          </li>
        </ol>
      </UiCard>
    </div>

    <UiModal
      v-model:open="removeOpen"
      :title="t('videos.deleteTitle')"
    >
      <p class="text-sm">
        {{ t('videos.deleteBody') }}
      </p>
      <template #footer>
        <UiButton @click="removeOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          :loading="removing"
          @click="remove"
        >
          {{ t('common.delete') }}
        </UiButton>
      </template>
    </UiModal>
    <UiModal
      v-model:open="mediaOpen"
      :title="t('videos.removeMediaTitle')"
    >
      <p class="text-sm">
        {{ t('videos.removeMediaBody') }}
      </p>
      <UiBanner
        v-if="hasFailed"
        tone="warn"
        class="mt-3"
      >
        {{ t('videos.removeMediaFailed') }}
      </UiBanner>
      <template #footer>
        <UiButton @click="mediaOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          :loading="deletingMedia"
          @click="deleteMedia"
        >
          {{ t('videos.removeMedia') }}
        </UiButton>
      </template>
    </UiModal>
  </div>
</template>
