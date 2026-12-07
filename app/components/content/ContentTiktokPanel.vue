<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// TikTok settings in the Buat video form, following the Direct Post audit requirements: account name from
// creator_info, privacy with no default, comment, Duet, and Stitch unchecked and greyed out when disabled on the
// account, commercial content disclosure, and a consent statement before scheduling.
export interface TiktokFormSettings {
  privacy: string
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
  disclose: boolean
  brandOrganic: boolean
  brandContent: boolean
}
interface CreatorInfo {
  username: string | null
  nickname: string | null
  privacyOptions: string[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxDurationSec: number | null
}
// videoSrc for the preview: an object URL for a freshly picked file, or /api/contents/{id}/video for saved content.
// bare: no box or TikTok chip, for when the panel already sits inside a box titled TikTok.
const props = defineProps<{ channels: { id: string, displayName: string }[], durationSec: number | null, error?: string, videoSrc?: string | null, bare?: boolean }>()
const model = defineModel<TiktokFormSettings>({ required: true })
// direct means this panel must be complete before scheduling.
const mode = defineModel<'direct' | 'inbox' | null>('mode', { default: null })
// Why scheduling must wait, or ''. Parents disable their schedule button and show this as its hover text, since
// TikTok wants the post button itself disabled in these cases rather than an error after clicking.
const blocked = defineModel<string>('blocked', { default: '' })
const { t } = useI18n()

const loading = ref(true)
const infos = ref<{ id: string, displayName: string, creator: CreatorInfo | null, error: string | null }[]>([])
watch(() => props.channels.map(c => c.id).join(','), async () => {
  loading.value = true
  const res = await Promise.all(props.channels.map(async (c) => {
    try {
      const r = await $fetch<{ mode: 'direct' | 'inbox', creator: CreatorInfo | null, error: string | null }>(`/api/channels/${c.id}/tiktok` as string)
      return { id: c.id, displayName: c.displayName, mode: r.mode, creator: r.creator, error: r.error }
    }
    catch {
      return { id: c.id, displayName: c.displayName, mode: 'direct' as const, creator: null, error: 'unreachable' }
    }
  }))
  infos.value = res
  mode.value = res.some(r => r.mode === 'direct') ? 'direct' : res.length ? 'inbox' : null
  loading.value = false
}, { immediate: true })

const creators = computed(() => infos.value.map(i => i.creator).filter((c): c is CreatorInfo => !!c))
// Several TikTok accounts in one brand share these settings, so privacy options are the intersection.
const privacyOptions = computed(() => {
  const [first, ...rest] = creators.value
  const common = (first?.privacyOptions ?? []).filter(p => rest.every(c => c.privacyOptions.includes(p)))
  return common.map(p => ({ value: p, label: t(`tiktok.privacy.${p}`) }))
})
const commentDisabled = computed(() => creators.value.some(c => c.commentDisabled))
const duetDisabled = computed(() => creators.value.some(c => c.duetDisabled))
const stitchDisabled = computed(() => creators.value.some(c => c.stitchDisabled))
const maxDuration = computed(() => Math.min(...creators.value.map(c => c.maxDurationSec ?? Infinity)))
const tooLong = computed(() => props.durationSec !== null && Number.isFinite(maxDuration.value) && props.durationSec > maxDuration.value)

// Interactions disabled on the account can't be checked.
watch([commentDisabled, duetDisabled, stitchDisabled], ([c, d, s]) => {
  if (c) model.value.allowComment = false
  if (d) model.value.allowDuet = false
  if (s) model.value.allowStitch = false
})
// Branded content can't be private.
watch(() => model.value.brandContent, (on) => {
  if (on && model.value.privacy === 'SELF_ONLY') model.value.privacy = ''
})
watch(() => model.value.disclose, (on) => {
  if (!on) Object.assign(model.value, { brandOrganic: false, brandContent: false })
})
const interactions = computed(() => [
  { key: 'allowComment' as const, label: t('tiktok.allowComment'), disabled: commentDisabled.value },
  { key: 'allowDuet' as const, label: t('tiktok.allowDuet'), disabled: duetDisabled.value },
  { key: 'allowStitch' as const, label: t('tiktok.allowStitch'), disabled: stitchDisabled.value },
])
// creator_info answers that the account can't post right now: stop and say so.
const CANNOT_POST = ['spam_risk_too_many_posts', 'spam_risk_user_banned_from_posting', 'reached_active_user_cap']
const cannotPost = computed(() => infos.value.some(i => i.error && CANNOT_POST.includes(i.error)))
watchEffect(() => {
  if (loading.value || mode.value !== 'direct') blocked.value = ''
  else if (cannotPost.value) blocked.value = t('tiktok.cannotPostNow')
  else if (tooLong.value) blocked.value = t('tiktok.tooLong', { max: maxDuration.value })
  else if (model.value.disclose && !model.value.brandOrganic && !model.value.brandContent) blocked.value = t('tiktok.discloseRequired')
  else blocked.value = ''
})
const MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en'
const BC_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en'
const label = computed(() => model.value.brandContent ? t('tiktok.labelPaid') : model.value.brandOrganic ? t('tiktok.labelPromo') : '')
</script>

<template>
  <div
    class="flex flex-col gap-3"
    :class="!bare && 'rounded-lg border border-line p-4'"
  >
    <div
      v-if="!bare || loading"
      class="flex items-center gap-2"
    >
      <UiPlatformChip
        v-if="!bare"
        platform="tiktok"
      />
      <span
        v-if="loading"
        class="text-xs text-muted"
      >{{ t('common.loading') }}</span>
    </div>

    <div
      v-if="!loading"
      class="flex flex-col gap-4 sm:flex-row"
    >
      <!-- Preview is required by TikTok's UX guidelines: users see the video that will be posted. -->
      <figure
        v-if="videoSrc"
        class="shrink-0 self-start"
      >
        <video
          :src="videoSrc"
          controls
          muted
          playsinline
          preload="metadata"
          class="aspect-[9/16] w-32 rounded-control bg-black object-contain"
          :aria-label="t('tiktok.preview')"
        />
        <figcaption class="mt-1 text-center text-xs text-muted">
          {{ t('tiktok.preview') }}
        </figcaption>
      </figure>
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <ul class="flex flex-col gap-1 text-sm">
          <li
            v-for="i in infos"
            :key="i.id"
            class="flex flex-wrap items-center gap-1.5"
          >
            <span class="text-muted">{{ t('tiktok.postingTo') }}</span>
            <span class="font-medium">{{ i.creator?.nickname ?? i.displayName }}</span>
            <span
              v-if="i.creator?.username"
              class="tech text-muted"
            >@{{ i.creator.username }}</span>
            <span
              v-if="i.error"
              class="text-xs text-bad"
            >{{ t(`tiktok.errors.${i.error}`, t('tiktok.errors.unreachable')) }}</span>
          </li>
        </ul>

        <p
          v-if="mode === 'inbox'"
          class="text-xs text-muted"
        >
          {{ t('tiktok.inboxNote') }}
        </p>

        <!-- Compact on one line, still per TikTok's guidelines: privacy with no default, interactions off at the start
             and greyed out when disabled on the account, content disclosure, and consent. -->
        <template v-else>
          <div class="flex flex-wrap items-center gap-2">
            <span class="w-60">
              <UiSelect
                v-model="model.privacy"
                :options="privacyOptions.map(o => ({ ...o, disabled: model.brandContent && o.value === 'SELF_ONLY' }))"
                :placeholder="t('tiktok.privacyLabel')"
                :invalid="!!error"
                :aria-label="t('tiktok.privacyLabel')"
              />
            </span>
            <span
              class="flex flex-wrap gap-1.5"
              role="group"
              :aria-label="t('tiktok.allowLabel')"
            >
              <button
                v-for="opt in interactions"
                :key="opt.key"
                type="button"
                class="h-8 rounded-full border px-3 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                :class="model[opt.key] ? 'border-accent bg-accent-soft font-semibold text-accent' : 'border-line text-muted hover:border-muted'"
                :aria-pressed="model[opt.key]"
                :disabled="opt.disabled"
                :title="opt.disabled ? t('tiktok.disabledInAccount') : t('tiktok.allowLabel')"
                @click="model[opt.key] = !model[opt.key]"
              >
                {{ opt.label }}
              </button>
            </span>
            <UiSwitch
              v-model="model.disclose"
              :label="t('tiktok.discloseShort')"
            />
            <button
              type="button"
              class="ml-auto flex size-8 items-center justify-center rounded-full text-muted hover:bg-box hover:text-fg"
              :aria-label="t('tiktok.coverNote')"
              :title="t('tiktok.coverNote')"
            >
              <Icon
                name="lucide:info"
                class="size-4"
                aria-hidden="true"
              />
            </button>
          </div>
          <p
            v-if="error"
            class="text-xs text-bad"
            role="alert"
          >
            {{ error }}
          </p>
          <div
            v-if="model.disclose"
            class="flex flex-col gap-2 rounded-control bg-box/40 p-3"
          >
            <p class="text-xs text-muted">
              {{ t('tiktok.discloseHint') }}
            </p>
            <UiCheckbox
              v-model="model.brandOrganic"
              :label="t('tiktok.brandOrganic')"
            />
            <UiCheckbox
              v-model="model.brandContent"
              :label="t('tiktok.brandContent')"
            />
            <p
              class="text-xs"
              :class="!model.brandOrganic && !model.brandContent ? 'text-warn' : 'text-muted'"
            >
              {{ !model.brandOrganic && !model.brandContent ? t('tiktok.discloseRequired') : label }}
            </p>
            <p
              v-if="model.brandContent"
              class="text-xs text-muted"
            >
              {{ t('tiktok.brandedNotPrivate') }}
            </p>
          </div>
          <p
            v-if="tooLong"
            class="text-xs text-bad"
          >
            {{ t('tiktok.tooLong', { max: maxDuration }) }}
          </p>
          <i18n-t
            :keypath="model.brandContent ? 'tiktok.consentBranded' : 'tiktok.consent'"
            tag="p"
            class="text-xs text-muted"
          >
            <template #music>
              <a
                :href="MUSIC_URL"
                target="_blank"
                rel="noopener"
                class="text-accent hover:underline"
              >{{ t('tiktok.musicLink') }}</a>
            </template>
            <template #bc>
              <a
                :href="BC_URL"
                target="_blank"
                rel="noopener"
                class="text-accent hover:underline"
              >{{ t('tiktok.bcLink') }}</a>
            </template>
          </i18n-t>
          <p class="text-xs text-muted">
            {{ t('tiktok.scheduledNote') }} {{ t('tiktok.processingNote') }}
          </p>
        </template>
      </div>
    </div>
  </div>
</template>
