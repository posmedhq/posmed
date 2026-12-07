<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import { composeCaption } from '#shared/caption'
import type { TiktokFormSettings } from './ContentTiktokPanel.vue'

// Main text in the video details, editable until any account starts sending. Once an account is publishing,
// published, or awaiting_manual, the platform already has the old text, so editing is locked.
const props = defineProps<{ content: ContentView }>()
const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const { parse } = useApiError()
const toast = useToast()

const LOCKED = ['publishing', 'published', 'awaiting_manual']
const locked = computed(() => props.content.targets.some(tg => LOCKED.includes(tg.status)))
const live = computed(() => props.content.targets.filter(tg => tg.status !== 'cancelled'))
const platforms = computed(() => [...new Set(live.value.map(tg => tg.platform))])
const tiktokChannels = computed(() => live.value.filter(tg => tg.platform === 'tiktok' && tg.channel).map(tg => ({ id: tg.channel!.id, displayName: tg.channel!.displayName })))
const hasYouTube = computed(() => platforms.value.includes('youtube'))

const editing = ref(false)
const saving = ref(false)
const error = ref('')
const fields = ref<Record<string, string>>({})
const title = ref('')
const text = ref('')
// Per-account text, keyed by target id.
const ownText = ref<Record<string, { title: string, caption: string }>>({})
const tiktok = ref<TiktokFormSettings>({ privacy: '', allowComment: false, allowDuet: false, allowStitch: false, disclose: false, brandOrganic: false, brandContent: false })
const tiktokMode = ref<'direct' | 'inbox' | null>(null)
const tiktokBlocked = ref('')

const caption = computed(() => composeCaption(props.content.text, props.content.hashtags))
// Hashtag suggestions from other videos in the same brand, loaded when the form opens.
const { data: tagData, execute: loadTags } = useLazyFetch<{ hashtags: string[] }>(() => `/api/brands/${props.content.brand?.id}/hashtags`, { server: false, immediate: false, default: () => ({ hashtags: [] }) })

function start() {
  if (props.content.brand) loadTags()
  const c = props.content
  title.value = c.title ?? ''
  // Legacy hashtags stored separately are merged into the caption, same as what gets sent to the platform.
  text.value = composeCaption(c.text, c.hashtags)
  // Legacy per-platform text is copied into every account on that platform, then saved per account.
  ownText.value = Object.fromEntries(live.value.map(tg => [tg.id, {
    title: tg.text?.title ?? c.platformText[tg.platform]?.title ?? '',
    caption: tg.text?.caption ?? c.platformText[tg.platform]?.caption ?? '',
  }]))
  const tk = (c.platformText.tiktok ?? {}) as Record<string, unknown>
  tiktok.value = {
    privacy: typeof tk.privacy === 'string' ? tk.privacy : '',
    allowComment: tk.allowComment === true,
    allowDuet: tk.allowDuet === true,
    allowStitch: tk.allowStitch === true,
    disclose: tk.brandOrganic === true || tk.brandContent === true,
    brandOrganic: tk.brandOrganic === true,
    brandContent: tk.brandContent === true,
  }
  fields.value = {}
  error.value = ''
  editing.value = true
}

async function save() {
  fields.value = {}
  error.value = ''
  if (tiktokChannels.value.length && tiktokMode.value === 'direct' && tiktok.value.disclose && !tiktok.value.brandOrganic && !tiktok.value.brandContent) {
    error.value = t('tiktok.discloseRequired')
    return
  }
  saving.value = true
  try {
    await $fetch(`/api/contents/${props.content.id}` as string, {
      method: 'PATCH',
      body: {
        title: title.value,
        text: text.value,
        hashtags: null,
        // Per-platform text is gone, everything is per account now. TikTok settings still go through tiktok.
        platformText: {},
        targets: Object.fromEntries(live.value.map(tg => [tg.id, {
          title: tg.platform === 'youtube' ? ownText.value[tg.id]?.title || null : null,
          caption: ownText.value[tg.id]?.caption || null,
        }])),
        ...(tiktokChannels.value.length
          ? {
              tiktok: {
                privacy: tiktok.value.privacy || undefined,
                allowComment: tiktok.value.allowComment,
                allowDuet: tiktok.value.allowDuet,
                allowStitch: tiktok.value.allowStitch,
                brandOrganic: tiktok.value.disclose && tiktok.value.brandOrganic,
                brandContent: tiktok.value.disclose && tiktok.value.brandContent,
              },
            }
          : {}),
      },
    })
    toast.show(t('videos.textSaved'), 'ok')
    editing.value = false
    emit('saved')
  }
  catch (err) {
    const parsed = parse(err)
    error.value = parsed.message
    fields.value = parsed.fields
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <UiCard>
    <div class="mb-3 flex items-center gap-2">
      <h2 class="flex-1">
        {{ t('create.mainText') }}
      </h2>
      <UiButton
        v-if="!editing && !locked"
        size="sm"
        icon="lucide:pencil"
        @click="start"
      >
        {{ t('common.edit') }}
      </UiButton>
      <span
        v-else-if="locked"
        class="flex items-center gap-1 text-xs text-muted"
      >
        <Icon
          name="lucide:lock"
          class="size-3.5"
          aria-hidden="true"
        />
        {{ t('videos.textLocked') }}
      </span>
    </div>

    <form
      v-if="editing"
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="save"
    >
      <UiField
        :label="t('create.titleLabel')"
        :tip="t('create.titleHintShort')"
        :error="fields.title"
        :optional="!hasYouTube"
      >
        <template #default="{ id, invalid, describedBy }">
          <UiInput
            :id="id"
            v-model="title"
            maxlength="100"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <UiField
        :label="t('create.caption')"
        :error="fields.text"
      >
        <template #default="{ id, invalid, describedBy }">
          <ContentCaptionInput
            :id="id"
            v-model="text"
            :rows="4"
            maxlength="5000"
            :suggestions="tagData?.hashtags ?? []"
            :invalid="invalid"
            :aria-describedby="describedBy"
          />
        </template>
      </UiField>
      <details
        class="group rounded-lg border border-line"
        :open="Object.values(ownText).some(o => o?.title || o?.caption)"
      >
        <summary class="flex cursor-pointer list-none items-center gap-1.5 px-4 py-3 text-[13px] font-medium [&::-webkit-details-marker]:hidden">
          <Icon
            name="lucide:chevron-right"
            class="size-4 transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
          {{ t('create.ownTextAll') }}
        </summary>
        <div class="flex flex-col gap-4 px-4 pb-4">
          <div
            v-for="tg in live"
            :key="tg.id"
            class="flex flex-col gap-2"
          >
            <span class="flex items-center gap-1.5 text-sm font-medium">
              <UiPlatformChip
                :platform="tg.platform"
                compact
              />
              {{ tg.channel?.handle || tg.channel?.displayName || t(`platform.${tg.platform}`) }}
            </span>
            <UiInput
              v-if="tg.platform === 'youtube'"
              v-model="ownText[tg.id]!.title"
              maxlength="100"
              :placeholder="t('create.ownTitlePlaceholder')"
              :invalid="!!fields[`targets.${tg.id}.title`]"
              :aria-label="t('create.ownTitleFor', { name: tg.channel?.handle || tg.channel?.displayName || tg.platform })"
            />
            <ContentCaptionInput
              v-model="ownText[tg.id]!.caption"
              :rows="2"
              :suggestions="tagData?.hashtags ?? []"
              :placeholder="t('create.ownCaptionPlaceholder')"
              :invalid="!!fields[`targets.${tg.id}.caption`]"
              :aria-label="t('create.ownCaptionFor', { name: tg.channel?.handle || tg.channel?.displayName || tg.platform })"
            />
          </div>
        </div>
      </details>

      <ContentTiktokPanel
        v-if="tiktokChannels.length"
        v-model="tiktok"
        v-model:mode="tiktokMode"
        v-model:blocked="tiktokBlocked"
        :channels="tiktokChannels"
        :duration-sec="content.durationSec"
        :error="fields['tiktok.privacy']"
        :video-src="`/api/contents/${content.id}/video`"
      />

      <UiBanner
        v-if="error"
        tone="bad"
      >
        {{ error }}
      </UiBanner>
      <div class="flex justify-end gap-2">
        <UiButton
          :disabled="saving"
          @click="editing = false"
        >
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          type="submit"
          variant="primary"
          :loading="saving"
          :disabled="!!tiktokBlocked"
          :title="tiktokBlocked || undefined"
        >
          {{ t('common.save') }}
        </UiButton>
      </div>
    </form>

    <template v-else>
      <p
        v-if="content.title"
        class="mb-1 text-sm font-semibold"
      >
        {{ content.title }}
      </p>
      <p
        v-if="caption"
        class="text-sm whitespace-pre-line"
      >
        {{ caption }}
      </p>
      <p
        v-if="!caption"
        class="text-sm text-muted"
      >
        {{ t('videos.noText') }}
      </p>
      <!-- Accounts with their own text are listed below the main text. -->
      <div
        v-for="tg in live.filter(x => x.text?.title || x.text?.caption)"
        :key="tg.id"
        class="mt-3 border-t border-line pt-3"
      >
        <span class="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
          <UiPlatformChip
            :platform="tg.platform"
            compact
          />
          {{ t('create.ownTextFor', { name: tg.channel?.handle || tg.channel?.displayName || tg.platform }) }}
        </span>
        <p
          v-if="tg.text.title"
          class="text-sm font-semibold"
        >
          {{ tg.text.title }}
        </p>
        <p
          v-if="tg.text.caption"
          class="text-sm whitespace-pre-line"
        >
          {{ tg.text.caption }}
        </p>
      </div>
    </template>
  </UiCard>
</template>
