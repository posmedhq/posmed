<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import type { TiktokFormSettings } from '~/components/content/ContentTiktokPanel.vue'
import { PHOTO_MAX_COUNT } from '#shared/photos'
// Video upload in a single composer card: brand, date, and check results on top, video and
// text in the middle, accounts with their times at the bottom. Hashtags are typed straight into the caption, with
// suggestions from previous videos. Each account can get its own text. TikTok settings open when needed, and a phone
// preview sits next to the form. Per-account times come from the brand's default times.
const { t, locale } = useI18n()
useHead({ title: t('create.title') })
const { parse } = useApiError()
const toast = useToast()
const { upload, cancel: cancelUpload, currentId: uploadingId, progress, uploading } = useVideoUpload()

const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const brands = computed(() => (brandData.value?.brands ?? []).filter(b => b.channels.length))
const brandId = ref(brands.value[0]?.id ?? '')
const brand = computed(() => brands.value.find(b => b.id === brandId.value) ?? null)
const brandOptions = computed(() => brands.value.map(b => ({ value: b.id, label: `${b.name} (${b.channels.map(c => t(`platform.${c.platform}`)).join(', ')})` })))

// Video or Foto. Foto mode swaps the video box for a photo strip, and YouTube and TikTok
// are disabled since they don't support photos yet.
const mode = ref<'video' | 'photo'>('video')
const photoDrafts = usePhotoDrafts()
const { photos, selected: photoSelected } = photoDrafts
const video = ref<UploadedVideo | null>(null)
const videoPreview = ref<string | null>(null)
onBeforeUnmount(() => videoPreview.value && URL.revokeObjectURL(videoPreview.value))
const videoError = ref('')
const fileInput = ref<HTMLInputElement>()
// Optional cover. Shrunk in the browser, uploaded through the server, then referenced on save.
const cover = ref<{ id: string, preview: string, width: number, height: number } | null>(null)
const coverInput = ref<HTMLInputElement>()
const coverError = ref('')
const coverUploading = ref(false)
const publishDate = ref('')
const { horizonDays } = useAuth()
const dateRange = computed(() => scheduleDateRange(brand.value?.timezone ?? 'Asia/Jakarta', horizonDays.value))
const title = ref('')
const text = ref('')
const enabled = ref<Record<string, boolean>>({})
const times = ref<Record<string, string>>({})
// Per-account text (title for YouTube, caption). Empty means follow the main text.
const ownText = ref<Record<string, { title: string, caption: string }>>({})
const ownOpen = ref<Record<string, boolean>>({})
const sameTime = ref('')
// Instagram accounts can publish as a Story (a video up to 60 seconds or a single photo, no caption).
const storyFor = ref<Record<string, boolean>>({})
const youtubePrivacy = ref<'public' | 'unlisted' | 'private'>('public')

// Leaving the page drops an upload in progress and everything typed so far, so ask first. Once saved,
// the content lives on its own page and leaving is fine.
const saved = ref(false)
const busyUploading = computed(() => uploading.value || coverUploading.value || photoDrafts.uploading.value)
const dirty = computed(() => !saved.value && (busyUploading.value || !!video.value || !!cover.value || photos.value.length > 0 || !!title.value.trim() || !!text.value.trim()))
const leaveOpen = ref(false)
let leaveAnswer: ((leave: boolean) => void) | null = null
// Files uploaded for a post that's abandoned are deleted right away instead of waiting for the daily cleanup.
// keepalive lets the request finish while the page goes away.
function dropUploads() {
  if (saved.value) return
  // A video still being sent is stopped first, then deleted like the rest. Its row already counts toward storage.
  cancelUpload()
  const ids = [uploadingId.value, video.value?.id, cover.value?.id, ...photos.value.map(p => p.uploadId)].filter((id): id is string => !!id)
  for (const id of ids) fetch(`/api/uploads/${id}?reason=left_page`, { method: 'DELETE', keepalive: true }).catch(() => {})
}
function answerLeave(leave: boolean) {
  if (leave) dropUploads()
  leaveOpen.value = false
  leaveAnswer?.(leave)
  leaveAnswer = null
}
onBeforeRouteLeave(() => {
  if (!dirty.value) return true
  leaveOpen.value = true
  return new Promise<boolean>((resolve) => {
    leaveAnswer = resolve
  })
})
// Closing the tab or reloading: browsers only allow their own generic prompt here.
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (!dirty.value) return
  e.preventDefault()
  e.returnValue = ''
}
// pagehide only fires once the tab really closes or reloads, after the browser prompt was confirmed.
function onPageHide() {
  if (dirty.value) dropUploads()
}
onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', onPageHide)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pagehide', onPageHide)
})
watch(leaveOpen, (open) => {
  if (!open && leaveAnswer) answerLeave(false)
})
const STORY_MAX_SEC = 60
const storyAllowed = computed(() => mode.value === 'photo' ? photos.value.length <= 1 : true)
const storyProblem = (id: string) => {
  if (!storyFor.value[id]) return ''
  if (!storyAllowed.value) return t('story.singleOnly')
  if (mode.value === 'video' && (video.value?.info?.durationSec ?? 0) > STORY_MAX_SEC) return t('story.tooLong', { max: STORY_MAX_SEC })
  return ''
}
// TikTok settings with no defaults (a Direct Post audit requirement). mode is filled in by the panel from the TikTok
// app.
const tiktok = ref<TiktokFormSettings>({ privacy: '', allowComment: false, allowDuet: false, allowStitch: false, disclose: false, brandOrganic: false, brandContent: false })
const tiktokMode = ref<'direct' | 'inbox' | null>(null)
const tiktokBlocked = ref('')
// TikTok wants the post button disabled, with the reason on hover, while its settings can't be posted.
const scheduleBlocked = computed(() => tiktokChannels.value.length && tiktokMode.value === 'direct' ? tiktokBlocked.value : '')
const tiktokOpen = ref(false)
const fields = ref<Record<string, string>>({})
const error = ref('')
const saving = ref<'' | 'scheduled' | 'draft'>('')

// When the brand changes, refill accounts and times from that brand's default times.
watch(brand, (b) => {
  if (!b) return
  enabled.value = Object.fromEntries(b.channels.map(c => [c.id, true]))
  times.value = Object.fromEntries(b.channels.map(c => [c.id, c.defaultTime]))
  ownText.value = Object.fromEntries(b.channels.map(c => [c.id, { title: '', caption: '' }]))
  ownOpen.value = {}
  if (!publishDate.value) publishDate.value = defaultPublishDate(b.timezone, b.channels.map(c => c.defaultTime))
  sameTime.value = soonTime(b.timezone)
}, { immediate: true })

// Current time, refreshed every 30 seconds to flag publish times that have already passed.
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  clock = setInterval(() => (now.value = Date.now()), 30_000)
})
onBeforeUnmount(() => {
  clearInterval(clock)
  clearTimeout(clashTimer)
})
// Active accounts whose publish time has passed. Saving anyway would publish the video right away, so the form
// refuses to schedule until the time or date is changed.
const pastIds = computed(() => {
  const b = brand.value
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(publishDate.value)) return new Set<string>()
  return new Set(b.channels
    .filter(c => enabled.value[c.id] && !blocked(c.platform) && /^\d{2}:\d{2}$/.test(times.value[c.id] ?? ''))
    .filter(c => zonedToMs(publishDate.value, times.value[c.id]!, b.timezone) <= now.value)
    .map(c => c.id))
})

// Per-platform checks. Foto mode uses the photo rules: Instagram and Facebook only, and Instagram is skipped when any
// photo chose "Lewati Instagram".
// Server disk has no public URL Instagram can download from, so photos only go to Facebook (same rule on the server).
const { data: storageInfo } = useLazyFetch<{ config: { driver: string } | null, publicMedia: boolean }>('/api/storage', { server: false })
const igNeedsUrl = computed(() => storageInfo.value?.config?.driver === 'local' && !storageInfo.value.publicMedia)
// The Instagram fit panel shows while the brand has an active Instagram account and bucket storage, and also when
// "Lewati Instagram" is selected, so that choice can be undone.
// The panel stays visible, with a note, even when Instagram can't take photos yet. Cropping happens in the browser.
// Preview platform for Foto mode. Can be picked by hand so the Instagram crop stays visible even when the Instagram
// account is turned off.
const photoPreviewPick = ref<'instagram' | 'facebook' | null>(null)
const photoPreviewPlatforms = computed(() => (['instagram', 'facebook'] as const).filter(p => brand.value?.channels.some(c => c.platform === p)))
const photoPreviewPlatform = computed(() => photoPreviewPick.value && photoPreviewPlatforms.value.includes(photoPreviewPick.value)
  ? photoPreviewPick.value
  : previewChannel.value?.platform === 'facebook' ? 'facebook' : (photoPreviewPlatforms.value[0] ?? 'instagram'))
const photoPreviewChannel = computed(() => brand.value?.channels.find(c => c.platform === photoPreviewPlatform.value) ?? null)
const headerChannel = computed(() => mode.value === 'photo' ? photoPreviewChannel.value : previewChannel.value)
// Photos only go to Instagram and Facebook for now. A brand without either can't post photos, so the photo picker
// is replaced with an explanation before anything gets uploaded, and the Foto tab is off when no brand can.
const PHOTO_PLATFORMS: Platform[] = ['instagram', 'facebook']
const brandTakesPhotos = (b: { channels: { platform: Platform }[] } | null | undefined) => !!b?.channels.some(c => PHOTO_PLATFORMS.includes(c.platform))
const photosPossible = computed(() => brands.value.some(b => brandTakesPhotos(b)))
const photoIgAvailable = computed(() => !!brand.value?.channels.some(c => c.platform === 'instagram' && enabled.value[c.id]))
const photoCheck = (platform: Platform) => {
  if (!photos.value.length) return null
  if (platform === 'facebook') return { ok: true, reasons: [] }
  if (platform === 'instagram' && igNeedsUrl.value) return { ok: false, reasons: [{ code: 'photo_needs_public_url' }] }
  if (platform === 'instagram') return photoDrafts.instagramSkipped.value ? { ok: false, reasons: [{ code: 'instagram_skipped' }] } : { ok: true, reasons: [] }
  return { ok: false, reasons: [{ code: 'photo_unsupported' }] }
}
const check = (platform: Platform) => mode.value === 'photo'
  ? (photoCheck(platform) ?? (['instagram', 'facebook'].includes(platform) ? null : { ok: false, reasons: [{ code: 'photo_unsupported' }] }))
  : video.value?.checks?.[platform] ?? null
const blocked = (platform: Platform) => check(platform)?.ok === false
const hasYouTube = computed(() => brand.value?.channels.some(c => c.platform === 'youtube' && enabled.value[c.id] && !blocked(c.platform)))
const tiktokChannels = computed(() => (brand.value?.channels ?? []).filter(c => c.platform === 'tiktok' && enabled.value[c.id] && !blocked(c.platform)))
// Hashtag suggestions from previous videos in the selected brand.
const { data: tagData } = useLazyFetch<{ hashtags: string[] }>(() => `/api/brands/${brandId.value}/hashtags`, { server: false, immediate: brands.value.length > 0, default: () => ({ hashtags: [] }) })
const activeChannels = computed(() => (brand.value?.channels ?? []).filter(c => enabled.value[c.id] && !blocked(c.platform)))
// Plan limit, checked as soon as the date, times, and accounts are known, so a full day shows up before the video is
// uploaded and Schedule is pressed. Saving checks again, this is only the early warning.
const quotaProblem = ref('')
const quotaPosts = computed(() => {
  const b = brand.value
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(publishDate.value)) return []
  return activeChannels.value
    .filter(c => /^\d{2}:\d{2}$/.test(times.value[c.id] ?? ''))
    .map(c => ({ platform: c.platform, at: zonedToMs(publishDate.value, times.value[c.id]!, b.timezone) }))
})
let quotaTimer: ReturnType<typeof setTimeout> | undefined
watch(quotaPosts, (posts) => {
  if (import.meta.server) return
  clearTimeout(quotaTimer)
  if (!posts.length) {
    quotaProblem.value = ''
    return
  }
  quotaTimer = setTimeout(async () => {
    try {
      const res = await $fetch<{ problem: { code: string } | null }>('/api/schedule/quota', { method: 'POST', body: { posts } })
      quotaProblem.value = res.problem ? t(`apiErrors.${res.problem.code}`) : ''
    }
    catch {
      quotaProblem.value = ''
    }
  }, 400)
}, { immediate: true, deep: true })
// Clash warning, rechecked whenever the date, time, or accounts change. Only a warning, scheduling still works.
const clashText = useClashText()
const clashes = ref<Record<string, ClashInfo>>({})
const clashSlots = computed(() => {
  const b = brand.value
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(publishDate.value)) return []
  return activeChannels.value
    .filter(c => /^\d{2}:\d{2}$/.test(times.value[c.id] ?? ''))
    .map(c => ({ channelId: c.id, at: zonedToMs(publishDate.value, times.value[c.id]!, b.timezone) }))
})
let clashTimer: ReturnType<typeof setTimeout> | undefined
watch(clashSlots, (slots) => {
  if (import.meta.server) return
  clearTimeout(clashTimer)
  if (!slots.length) {
    clashes.value = {}
    return
  }
  clashTimer = setTimeout(async () => {
    try {
      const res = await $fetch<{ clashes: ClashInfo[] }>('/api/schedule/clashes', { method: 'POST', body: { slots } })
      clashes.value = Object.fromEntries(res.clashes.map(c => [c.channelId, c]))
    }
    catch {
      // The clash check is just extra. If it fails, the form still works.
      clashes.value = {}
    }
  }, 400)
}, { immediate: true, deep: true })
// Only suggest a time on the same date, since the date applies to every account.
function clashSuggestion(id: string) {
  const c = clashes.value[id]
  if (!c || !brand.value) return null
  const p = zonedParts(c.suggestion, brand.value.timezone)
  return p.date === publishDate.value ? p.time : null
}
const blockedCount = computed(() => (brand.value?.channels ?? []).filter(c => blocked(c.platform)).length)
const timeSpan = computed(() => {
  const list = activeChannels.value.map(c => times.value[c.id] ?? '').filter(v => /^\d{2}:\d{2}$/.test(v)).sort()
  return list.length ? { from: list[0]!, to: list.at(-1)! } : null
})
// TikTok privacy is required for Direct Post, so the panel opens right away (with the phone preview) until a privacy
// option is chosen. After that the panel can be closed.
watch(tiktokMode, (m) => {
  if (m === 'direct' && !tiktok.value.privacy) tiktokOpen.value = true
})
const tiktokSummary = computed(() => tiktokMode.value === 'inbox'
  ? t('create.tiktokInbox')
  : tiktok.value.privacy ? t('create.tiktokPrivacy', { value: t(`tiktok.privacy.${tiktok.value.privacy}`) }) : t('create.tiktokPrivacyMissing'))
// Phone preview next to the form, one account at a time: the account whose custom text was opened last, or the first
// account.
// Custom account text wins over the main text.
const previewPick = ref<string | null>(null)
function toggleOwn(id: string) {
  ownOpen.value[id] = !ownOpen.value[id]
  if (ownOpen.value[id]) previewPick.value = id
}
const previewChannel = computed(() => activeChannels.value.find(c => c.id === previewPick.value) ?? activeChannels.value[0] ?? null)
// Stories have no caption, so neither does the preview.
const previewCaption = computed(() => previewChannel.value && storyFor.value[previewChannel.value.id] && previewChannel.value.platform === 'instagram'
  ? ''
  : (previewChannel.value && ownText.value[previewChannel.value.id]?.caption) || text.value)
const previewTitle = computed(() => previewChannel.value?.platform === 'youtube' ? (ownText.value[previewChannel.value.id]?.title || title.value || null) : null)
const hasOwn = (id: string) => !!(ownText.value[id]?.title || ownText.value[id]?.caption)
const reasonText = (r: { code: string } & Record<string, string | number>) => t(`upload.reasons.${r.code}`, r)

async function pickVideo(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) await useVideoFile(file)
}
async function useVideoFile(file: File) {
  videoError.value = ''
  try {
    const res = await upload(file)
    if (res.status === 'invalid') {
      videoError.value = t(`upload.invalid.${res.errorCode}`)
      return
    }
    video.value = res
    // The TikTok panel preview uses the local file, no need to download it again from storage.
    if (videoPreview.value) URL.revokeObjectURL(videoPreview.value)
    videoPreview.value = URL.createObjectURL(file)
  }
  catch (err) {
    videoError.value = err instanceof Error && err.message.startsWith('upload_') ? t('upload.errors.transfer') : parse(err).message
  }
  finally {
    if (fileInput.value) fileInput.value.value = ''
  }
}

// Permanent thumbnail from the cover, or from a video frame when there's no cover. Failing to make one doesn't block
// the save, the post list then falls back to the cover or the platform thumbnail.
async function uploadThumb(): Promise<string | null> {
  try {
    const firstPhoto = photos.value.find(p => p.uploadId)
    const blob = mode.value === 'photo'
      ? (firstPhoto ? await thumbFromImage(firstPhoto.url) : null)
      : cover.value ? await thumbFromImage(cover.value.preview) : videoPreview.value ? await thumbFromVideo(videoPreview.value) : null
    if (!blob) return null
    const res = await $fetch<{ id: string }>('/api/uploads/thumb', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } })
    return res.id
  }
  catch {
    return null
  }
}

async function pickCover(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) await useCoverFile(file)
}
async function useCoverFile(file: File) {
  coverError.value = ''
  coverUploading.value = true
  try {
    const blob = await resizeCover(file)
    const res = await $fetch<{ id: string, width: number, height: number }>('/api/uploads/cover', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } })
    if (cover.value) URL.revokeObjectURL(cover.value.preview)
    cover.value = { id: res.id, preview: URL.createObjectURL(blob), width: res.width, height: res.height }
  }
  catch (err) {
    coverError.value = err instanceof Error && err.message.startsWith('image_') ? t(`create.coverErrors.${err.message}`) : (parse(err).fields.cover || parse(err).message)
  }
  finally {
    coverUploading.value = false
    if (coverInput.value) coverInput.value.value = ''
  }
}
// Drag and drop files onto the video box or the preview card. A video file replaces the video, an image replaces the
// cover.
const dropOver = ref(false)
let dragDepth = 0
function onDragEnter(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  dragDepth++
  dropOver.value = true
}
function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dropOver.value = false
}
async function onDrop(e: DragEvent) {
  dragDepth = 0
  dropOver.value = false
  if (mode.value === 'photo') {
    await addPhotos([...(e.dataTransfer?.files ?? [])])
    return
  }
  const file = e.dataTransfer?.files?.[0]
  if (!file || uploading.value) return
  if (file.type.startsWith('video/')) await useVideoFile(file)
  else if (file.type.startsWith('image/')) await useCoverFile(file)
  else videoError.value = t('create.dropUnsupported')
}

async function addPhotos(files: File[]) {
  const left = await photoDrafts.add(files)
  if (left > 0) toast.show(t('photos.tooMany', { max: PHOTO_MAX_COUNT }), 'bad')
}

function removeCover() {
  if (cover.value) URL.revokeObjectURL(cover.value.preview)
  cover.value = null
}
onBeforeUnmount(removeCover)

function applySameTime() {
  for (const id of Object.keys(times.value)) times.value[id] = sameTime.value
}

async function submit(status: 'scheduled' | 'draft') {
  if (!brand.value) return
  fields.value = {}
  error.value = ''
  if (mode.value === 'video' && !video.value) {
    fields.value = { uploadId: t('create.videoRequired') }
    return
  }
  if (mode.value === 'photo' && (!photoDrafts.payload.value.length || photoDrafts.uploading.value || photos.value.some(p => p.error))) {
    fields.value = { uploadId: photoDrafts.uploading.value ? t('photos.stillUploading') : photos.value.some(p => p.error) ? t('photos.removeFailed') : t('photos.required') }
    return
  }
  now.value = Date.now()
  if (activeChannels.value.some(c => storyProblem(c.id))) {
    error.value = activeChannels.value.map(c => storyProblem(c.id)).find(Boolean)!
    return
  }
  if (status === 'scheduled' && pastIds.value.size) {
    error.value = t('create.timePastError')
    return
  }
  if (status === 'scheduled' && tiktokChannels.value.length && tiktokMode.value === 'direct') {
    if (!tiktok.value.privacy) fields.value = { 'tiktok.privacy': t('tiktok.privacyRequired') }
    if (tiktok.value.disclose && !tiktok.value.brandOrganic && !tiktok.value.brandContent) error.value = t('tiktok.discloseRequired')
    if (Object.keys(fields.value).length || error.value) {
      tiktokOpen.value = true
      return
    }
  }
  saving.value = status
  try {
    // Build and upload the Instagram version (crop or pad) now, only if Instagram is part of this publish.
    if (mode.value === 'photo' && activeChannels.value.some(c => c.platform === 'instagram')) await photoDrafts.prepareInstagram()
    const thumbUploadId = await uploadThumb()
    const res = await $fetch<{ content: ContentView, skipped: { platform: Platform }[] }>('/api/contents' as string, {
      method: 'POST',
      body: {
        brandId: brand.value.id,
        uploadId: mode.value === 'video' ? video.value!.id : null,
        photos: mode.value === 'photo' ? photoDrafts.payload.value : undefined,
        coverUploadId: mode.value === 'video' ? cover.value?.id ?? null : null,
        thumbUploadId,
        title: title.value,
        text: text.value,
        tiktok: tiktokChannels.value.length
          ? {
              privacy: tiktok.value.privacy || undefined,
              allowComment: tiktok.value.allowComment,
              allowDuet: tiktok.value.allowDuet,
              allowStitch: tiktok.value.allowStitch,
              brandOrganic: tiktok.value.disclose && tiktok.value.brandOrganic,
              brandContent: tiktok.value.disclose && tiktok.value.brandContent,
            }
          : null,
        youtube: hasYouTube.value ? { privacy: youtubePrivacy.value } : null,
        publishDate: publishDate.value,
        channels: Object.fromEntries(brand.value.channels.map(c => [c.id, {
          enabled: enabled.value[c.id] && !blocked(c.platform),
          time: times.value[c.id],
          title: c.platform === 'youtube' ? ownText.value[c.id]?.title || null : null,
          caption: ownText.value[c.id]?.caption || null,
          format: c.platform === 'instagram' && storyFor.value[c.id] ? 'story' : undefined,
        }])),
        status,
      },
    })
    toast.show(t(status === 'draft' ? 'create.savedDraft' : 'create.scheduled', { n: res.content.targets.length }), 'ok')
    saved.value = true
    await navigateTo(`/video/${res.content.id}`)
  }
  catch (err) {
    const parsed = parse(err)
    error.value = parsed.message
    fields.value = parsed.fields
    if (parsed.fields['tiktok.privacy']) tiktokOpen.value = true
    // Open the rejected account's custom text so the error is visible.
    for (const key of Object.keys(parsed.fields)) {
      const m = key.match(/^channels\.([^.]+)\.(title|caption)$/)
      if (m) ownOpen.value[m[1]!] = true
    }
  }
  finally {
    saving.value = ''
  }
}
const mb = (bytes: number) => (bytes / 1024 ** 2).toLocaleString(locale.value, { maximumFractionDigits: 1 })
</script>

<template>
  <div class="flex w-full flex-col gap-3">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1>{{ mode === 'photo' ? t('photos.title') : t('create.title') }}</h1>
      <!-- Video or Foto toggle. Whatever was picked in the other mode is kept while the page stays open. -->
      <div
        v-if="brands.length"
        class="inline-flex gap-0.5 rounded-[10px] bg-box p-[3px]"
        role="group"
        :aria-label="t('photos.kind')"
      >
        <button
          v-for="m in (['video', 'photo'] as const)"
          :key="m"
          type="button"
          class="flex h-[30px] items-center gap-1.5 rounded-lg px-3.5 text-[13px]"
          :class="mode === m ? 'bg-surface font-semibold text-fg shadow-card' : 'font-medium text-muted hover:text-fg'"
          :aria-pressed="mode === m"
          :disabled="m === 'photo' && !photosPossible && mode !== 'photo'"
          :title="m === 'photo' && !photosPossible ? t('photos.noPhotoAccount') : undefined"
          @click="mode = m; fields = {}"
        >
          <Icon
            :name="m === 'video' ? 'lucide:clapperboard' : 'lucide:images'"
            class="size-4"
            aria-hidden="true"
          />
          {{ m === 'video' ? t('photos.kindVideo') : t('photos.kindPhoto') }}
        </button>
      </div>
      <span class="text-xs text-muted">{{ mode === 'photo' ? t('photos.tagline') : t('create.tagline') }}</span>
    </div>

    <UiCard v-if="!brands.length">
      <UiEmpty
        illustration="brands"
        :title="t('create.noBrandTitle')"
        :description="t('create.noBrandBody')"
      >
        <UiButton
          to="/brand"
          variant="primary"
        >
          {{ t('create.openBrands') }}
        </UiButton>
      </UiEmpty>
    </UiCard>

    <div
      v-else
      class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <form
        class="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
        novalidate
        @submit.prevent="submit('scheduled')"
      >
        <!-- Foto mode: photo strip and Instagram fit panel on top, in place of the video box. -->
        <div
          v-if="mode === 'photo' && !brandTakesPhotos(brand)"
          class="border-b border-line p-5"
        >
          <UiBanner tone="warn">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span>{{ photosPossible ? t('photos.brandNoPhotoAccount') : t('photos.noPhotoAccount') }}</span>
              <UiButton
                size="sm"
                to="/accounts"
              >
                {{ t('photos.connectAccount') }}
              </UiButton>
            </div>
          </UiBanner>
        </div>
        <ContentPhotoStrip
          v-else-if="mode === 'photo'"
          v-model:selected="photoSelected"
          :photos="photos"
          :instagram="photoIgAvailable"
          :instagram-note="igNeedsUrl ? t('photos.igNeedsUrl') : ''"
          class="border-b border-line"
          @add="addPhotos"
          @remove="photoDrafts.remove"
          @move="photoDrafts.move"
          @fit="photoDrafts.setFit"
          @color="(i, c) => photos[i] && (photos[i].color = c)"
        />
        <!-- Video and text. -->
        <div class="flex flex-col gap-5 p-5 sm:flex-row">
          <div
            v-if="mode === 'video'"
            class="flex shrink-0 gap-3 sm:w-[170px] sm:flex-col"
          >
            <input
              ref="fileInput"
              type="file"
              accept="video/mp4"
              class="sr-only"
              :aria-label="t('upload.choose')"
              @change="pickVideo"
            >
            <input
              ref="coverInput"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              class="sr-only"
              :aria-label="t('create.coverChoose')"
              @change="pickCover"
            >
            <div
              class="relative aspect-[9/16] w-28 shrink-0 overflow-hidden rounded-control transition-shadow sm:w-full"
              :class="dropOver && 'ring-2 ring-accent ring-offset-2'"
              @dragenter.prevent="onDragEnter"
              @dragover.prevent
              @dragleave="onDragLeave"
              @drop.prevent="onDrop"
            >
              <video
                v-if="video && videoPreview"
                :src="videoPreview"
                :poster="cover?.preview"
                muted
                playsinline
                preload="metadata"
                class="size-full bg-ink object-cover"
                :aria-label="video.filename"
              />
              <button
                v-else
                type="button"
                class="flex size-full flex-col items-center justify-center gap-1.5 border border-dashed bg-box/50 px-2 text-center text-xs font-medium text-muted hover:border-accent hover:text-accent"
                :class="videoError || fields.uploadId ? 'border-bad' : 'border-line'"
                :disabled="uploading"
                @click="fileInput?.click()"
              >
                <UiSpinner
                  v-if="uploading"
                  class="size-5"
                />
                <Icon
                  v-else
                  name="lucide:upload"
                  class="size-5"
                  aria-hidden="true"
                />
                {{ uploading ? `${progress}%` : t('create.dropHint') }}
              </button>
              <!-- Video check result as a badge: a green check when every account passes, otherwise the number of
                   rejected accounts. Rejection reasons show on each account's row. -->
              <span
                v-if="video && !uploading"
                class="absolute top-1.5 right-1.5 flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full px-1 text-[11px] font-bold shadow-card"
                :class="blockedCount ? 'bg-bad text-white' : 'bg-ok text-white'"
                role="img"
                :aria-label="blockedCount ? t('create.checkBlocked', { n: blockedCount }) : t('create.checkOk', { n: brand?.channels.length ?? 0 })"
                :title="blockedCount ? t('create.checkBlocked', { n: blockedCount }) : t('create.checkOk', { n: brand?.channels.length ?? 0 })"
              >
                <Icon
                  :name="blockedCount ? 'lucide:triangle-alert' : 'lucide:check'"
                  class="size-3.5"
                  aria-hidden="true"
                />
                <span v-if="blockedCount">{{ blockedCount }}</span>
              </span>
              <!-- With a video, the cover shows as the video poster with a label. Without one, the cover shows small
                   in the corner. -->
              <span
                v-if="cover && video"
                class="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/60 py-0.5 pr-0.5 pl-1.5 text-[10.5px] font-semibold text-white"
              >
                {{ t('create.cover') }}
                <button
                  type="button"
                  class="flex size-4 items-center justify-center rounded-sm hover:bg-white/20"
                  :aria-label="t('create.coverRemove')"
                  :title="t('create.coverRemove')"
                  @click="removeCover"
                >
                  <Icon
                    name="lucide:x"
                    class="size-3"
                    aria-hidden="true"
                  />
                </button>
              </span>
              <img
                v-else-if="cover"
                :src="cover.preview"
                :alt="t('create.coverPreview')"
                class="absolute bottom-1.5 left-1.5 h-12 w-[27px] rounded-sm border border-white object-cover shadow-card"
              >
            </div>
            <!-- Info and buttons under the video box, centered and equal width so it looks symmetric. -->
            <div class="flex min-w-0 flex-1 flex-col items-center gap-2">
              <div
                v-if="video || uploading"
                class="flex flex-col items-center gap-1"
              >
                <span
                  v-if="video?.info"
                  class="tech text-[11px] text-muted"
                >{{ video.info.durationSec?.toFixed(0) ?? '?' }} {{ t('upload.seconds') }} · {{ mb(video.sizeBytes) }} MB</span>
                <span
                  v-if="uploading"
                  class="tech text-[11px] text-muted"
                >{{ t('create.uploadingPct', { n: progress }) }}</span>
              </div>
              <div class="grid w-full grid-cols-2 gap-1.5">
                <UiButton
                  size="sm"
                  icon="lucide:upload"
                  class="justify-center"
                  :loading="uploading"
                  :aria-label="video ? t('create.replaceVideo') : t('upload.choose')"
                  @click="fileInput?.click()"
                >
                  {{ t('create.videoShort') }}
                </UiButton>
                <UiButton
                  size="sm"
                  icon="lucide:image"
                  class="justify-center"
                  :loading="coverUploading"
                  :aria-label="cover ? t('create.coverReplace') : t('create.coverChoose')"
                  @click="coverInput?.click()"
                >
                  {{ t('create.cover') }}
                </UiButton>
              </div>
            </div>
          </div>

          <div class="flex min-w-0 flex-1 flex-col gap-3">
            <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
              <UiField :label="t('create.brand')">
                <template #default="{ id }">
                  <UiSelect
                    :id="id"
                    v-model="brandId"
                    :options="brandOptions"
                  />
                </template>
              </UiField>
              <UiField
                :label="t('create.date')"
                :tip="t('create.dateHint', { tz: brand?.timezone ?? '' })"
                :error="fields.publishDate"
              >
                <template #default="{ id, invalid, describedBy }">
                  <UiInput
                    :id="id"
                    v-model="publishDate"
                    type="date"
                    :min="dateRange.min"
                    :max="dateRange.max"
                    :invalid="invalid"
                    :aria-describedby="describedBy"
                  />
                </template>
              </UiField>
            </div>
            <p
              v-if="brand?.pausedAt"
              class="flex items-start gap-1.5 text-xs text-warn"
            >
              <Icon
                name="lucide:circle-pause"
                class="mt-px size-3.5 shrink-0"
                aria-hidden="true"
              />
              {{ t('brands.pause.composerNote') }}
            </p>
            <p
              v-if="videoError || fields.uploadId || coverError || fields.coverUploadId"
              class="text-xs text-bad"
              role="alert"
            >
              {{ videoError || fields.uploadId || coverError || fields.coverUploadId }}
            </p>
            <UiField
              v-if="mode === 'video'"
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
                  :placeholder="t('create.titlePlaceholder')"
                  :invalid="invalid"
                  :aria-describedby="describedBy"
                />
              </template>
            </UiField>
            <UiField
              :label="t('create.caption')"
              :hint="t('create.captionHint')"
              :error="fields.text"
            >
              <template #default="{ id, invalid, describedBy }">
                <ContentCaptionInput
                  :id="id"
                  v-model="text"
                  :rows="5"
                  maxlength="5000"
                  :suggestions="tagData?.hashtags ?? []"
                  :placeholder="t('create.captionPlaceholder')"
                  :invalid="invalid"
                  :aria-describedby="describedBy"
                />
              </template>
            </UiField>
          </div>
        </div>

        <!-- Accounts and publish times. -->
        <div class="flex flex-col gap-2 px-5 pb-4">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="mr-auto text-sm font-semibold">
              {{ t('create.publishOn') }}
            </h2>
            <span class="w-24"><UiTimeInput
              v-model="sameTime"
              size="sm"
              class="tech"
              :aria-label="t('create.sameTimeLabel')"
            /></span>
            <UiButton
              size="sm"
              variant="ghost"
              @click="applySameTime"
            >
              {{ t('create.sameTime') }}
            </UiButton>
          </div>
          <ul class="flex flex-col gap-2">
            <li
              v-for="c in brand?.channels ?? []"
              :key="c.id"
              class="flex flex-col rounded-[10px] border"
              :class="[blocked(c.platform) ? (mode === 'photo' ? 'border-line bg-box/60 opacity-70' : 'border-bad/40 bg-bad-bg/40') : pastIds.has(c.id) || (enabled[c.id] && clashes[c.id]) ? 'border-warn-line' : 'border-line']"
            >
              <div class="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5">
                <!-- Accounts that can't take this content show as disabled, without changing their original
                     selection. -->
                <UiSwitch
                  :model-value="!!enabled[c.id] && !blocked(c.platform)"
                  :label="t('create.enableFor', { name: c.displayName })"
                  hide-label
                  :disabled="blocked(c.platform)"
                  @update:model-value="(v: boolean) => (enabled[c.id] = v)"
                />
                <UiPlatformChip
                  :platform="c.platform"
                  compact
                />
                <!-- One row per account: the name, then the check note or the passed-time warning beside it. -->
                <span class="flex min-w-0 flex-1 items-baseline gap-2">
                  <span class="shrink-0 text-sm font-medium">{{ c.handle || c.displayName }}</span>
                  <span
                    v-if="blocked(c.platform)"
                    class="truncate text-xs"
                    :class="mode === 'photo' ? 'text-muted' : 'text-bad'"
                    :title="check(c.platform)!.reasons.map(reasonText).join(', ')"
                  >{{ check(c.platform)!.reasons.map(reasonText).join(', ') }}</span>
                  <span
                    v-else-if="pastIds.has(c.id)"
                    class="truncate text-xs text-warn"
                  >{{ t('create.timePast') }}</span>
                  <span
                    v-else-if="enabled[c.id] && storyProblem(c.id)"
                    class="truncate text-xs text-warn"
                  >{{ storyProblem(c.id) }}</span>
                  <template v-else-if="enabled[c.id] && clashes[c.id] && brand">
                    <span
                      class="truncate text-xs text-warn"
                      :title="clashText.short(clashes[c.id]!, brand.timezone)"
                    >{{ clashText.short(clashes[c.id]!, brand.timezone) }}</span>
                    <button
                      v-if="clashSuggestion(c.id)"
                      type="button"
                      class="shrink-0 text-xs font-medium text-accent hover:underline"
                      @click="times[c.id] = clashSuggestion(c.id)!"
                    >
                      {{ t('clash.use', { time: clashSuggestion(c.id) }) }}
                    </button>
                  </template>
                </span>
                <!-- Instagram: Reels or feed, or Story. A carousel can't be a Story. On phones it drops to its own
                     line under the name, otherwise the time and pencil get pushed out of the card. -->
                <span
                  v-if="c.platform === 'instagram' && !blocked(c.platform) && enabled[c.id] && storyAllowed"
                  class="order-last flex basis-full pb-1 pl-[4.625rem] sm:order-none sm:basis-auto sm:pb-0 sm:pl-0"
                ><span
                  class="inline-flex shrink-0 gap-0.5 rounded-lg bg-box p-0.5"
                  role="group"
                  :aria-label="t('story.formatFor', { name: c.handle || c.displayName })"
                >
                  <button
                    v-for="f in [false, true]"
                    :key="String(f)"
                    type="button"
                    class="rounded-md px-2 py-0.5 text-xs"
                    :class="!!storyFor[c.id] === f ? 'bg-surface font-semibold text-fg shadow-card' : 'font-medium text-muted hover:text-fg'"
                    :aria-pressed="!!storyFor[c.id] === f"
                    @click="storyFor[c.id] = f"
                  >{{ f ? t('story.story') : mode === 'photo' ? t('story.feed') : t('story.reels') }}</button>
                </span></span>
                <span class="w-24 shrink-0"><UiTimeInput
                  v-model="times[c.id]"
                  size="sm"
                  class="tech"
                  :disabled="!enabled[c.id] || blocked(c.platform)"
                  :invalid="!!fields[`channels.${c.id}`] || pastIds.has(c.id)"
                  :aria-label="t('brands.timeFor', { name: c.displayName })"
                /></span>
                <button
                  type="button"
                  class="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-box disabled:cursor-not-allowed disabled:opacity-40"
                  :class="hasOwn(c.id) ? 'text-accent' : 'text-muted'"
                  :aria-label="t('create.ownTextFor', { name: c.handle || c.displayName })"
                  :aria-expanded="!!ownOpen[c.id]"
                  :title="hasOwn(c.id) ? t('create.ownTextSet') : t('create.ownText')"
                  :disabled="!enabled[c.id] || blocked(c.platform)"
                  @click="toggleOwn(c.id)"
                >
                  <Icon
                    :name="hasOwn(c.id) ? 'lucide:file-pen-line' : 'lucide:pencil'"
                    class="size-4"
                    aria-hidden="true"
                  />
                </button>
              </div>
              <!-- Custom text for this account. Empty means follow the main title and caption. -->
              <div
                v-if="ownOpen[c.id] && ownText[c.id]"
                class="flex flex-col gap-2 border-t border-line px-2.5 py-2.5"
              >
                <UiInput
                  v-if="c.platform === 'youtube'"
                  v-model="ownText[c.id]!.title"
                  maxlength="100"
                  :placeholder="title || t('create.ownTitlePlaceholder')"
                  :invalid="!!fields[`channels.${c.id}.title`]"
                  :aria-label="t('create.ownTitleFor', { name: c.handle || c.displayName })"
                />
                <ContentCaptionInput
                  v-model="ownText[c.id]!.caption"
                  :rows="3"
                  :maxlength="c.platform === 'youtube' ? 5000 : 2200"
                  :suggestions="tagData?.hashtags ?? []"
                  :placeholder="t('create.ownCaptionPlaceholder')"
                  :invalid="!!fields[`channels.${c.id}.caption`]"
                  :aria-label="t('create.ownCaptionFor', { name: c.handle || c.displayName })"
                />
                <p
                  v-if="fields[`channels.${c.id}.title`] || fields[`channels.${c.id}.caption`]"
                  class="text-xs text-bad"
                  role="alert"
                >
                  {{ fields[`channels.${c.id}.title`] || fields[`channels.${c.id}.caption`] }}
                </p>
              </div>
            </li>
          </ul>
          <p
            v-if="fields.channels"
            class="text-xs text-bad"
            role="alert"
          >
            {{ fields.channels }}
          </p>
        </div>

        <!-- YouTube visibility. Public is scheduled, unlisted and private are uploaded as they are. -->
        <div
          v-if="hasYouTube"
          class="mx-5 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-line px-3 py-2.5"
        >
          <UiPlatformChip
            platform="youtube"
            compact
          />
          <label
            for="youtube-privacy"
            class="text-sm font-semibold"
          >{{ t('create.youtubePrivacy') }}</label>
          <UiSelect
            id="youtube-privacy"
            v-model="youtubePrivacy"
            size="sm"
            class="w-32"
            :options="(['public', 'unlisted', 'private'] as const).map(v => ({ value: v, label: t(`youtube.privacy.${v}`) }))"
          />
          <span class="text-xs text-muted">{{ t(`create.youtubePrivacyHint.${youtubePrivacy}`) }}</span>
        </div>

        <!-- TikTok settings, opened when needed. -->
        <div
          v-if="tiktokChannels.length"
          class="mx-5 mb-4 rounded-control border"
          :class="fields['tiktok.privacy'] ? 'border-bad' : 'border-line'"
        >
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2.5 text-left"
            :aria-expanded="tiktokOpen"
            @click="tiktokOpen = !tiktokOpen"
          >
            <UiPlatformChip
              platform="tiktok"
              compact
            />
            <span class="text-sm font-semibold">{{ t('create.tiktokSettings') }}</span>
            <span
              class="truncate text-xs"
              :class="tiktokMode === 'direct' && !tiktok.privacy ? 'text-warn' : 'text-muted'"
            >{{ tiktokSummary }}</span>
            <Icon
              name="lucide:chevron-down"
              class="ml-auto size-4 shrink-0 transition-transform"
              :class="tiktokOpen && 'rotate-180'"
              aria-hidden="true"
            />
          </button>
          <!-- v-show so the panel keeps loading the TikTok account info (mode and privacy options) even while
               closed. -->
          <div
            v-show="tiktokOpen"
            class="flex border-t border-line p-3"
          >
            <div class="min-w-0 flex-1">
              <ContentTiktokPanel
                v-model="tiktok"
                v-model:mode="tiktokMode"
                v-model:blocked="tiktokBlocked"
                bare
                :channels="tiktokChannels"
                :duration-sec="video?.info?.durationSec ?? null"
                :error="fields['tiktok.privacy']"
              />
            </div>
          </div>
        </div>

        <div
          v-if="error"
          class="px-5 pb-3"
        >
          <UiBanner tone="bad">
            {{ error }}
          </UiBanner>
        </div>
        <div
          v-else-if="quotaProblem"
          class="px-5 pb-3"
        >
          <UiBanner tone="warn">
            {{ quotaProblem }}
          </UiBanner>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 border-t border-line px-5 py-3">
          <span class="flex-1" />
          <span
            v-if="timeSpan"
            class="tech text-xs text-muted"
          >{{ timeSpan.from === timeSpan.to ? t('create.summaryOne', { n: activeChannels.length, time: timeSpan.from }, activeChannels.length) : t('create.summary', { n: activeChannels.length, from: timeSpan.from, to: timeSpan.to }, activeChannels.length) }}</span>
          <UiButton
            :loading="saving === 'draft'"
            :disabled="uploading || !!saving"
            @click="submit('draft')"
          >
            {{ t('create.saveDraft') }}
          </UiButton>
          <UiButton
            type="submit"
            variant="primary"
            icon="lucide:calendar-days"
            :loading="saving === 'scheduled'"
            :disabled="uploading || !!saving || !!scheduleBlocked"
            :title="scheduleBlocked || undefined"
          >
            {{ t('create.schedule') }}
          </UiButton>
        </div>
      </form>

      <!-- Phone preview follows sample C and stays visible while scrolling. Hidden on narrow screens. -->
      <!-- top-[72px]: below the topbar, which is also sticky (56px tall), plus 16px of spacing. -->
      <aside
        class="sticky top-[72px] hidden flex-col gap-4 rounded-card border bg-surface p-4 shadow-card transition-colors lg:flex"
        :class="dropOver ? 'border-accent bg-accent-soft' : 'border-line'"
        @dragenter.prevent="onDragEnter"
        @dragover.prevent
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">
            {{ t('preview.title') }}
          </h2>
          <span
            v-if="headerChannel"
            class="flex min-w-0 items-center gap-1 text-xs text-muted"
          >
            <UiPlatformChip
              :platform="headerChannel.platform"
              compact
            />
            <span class="truncate">{{ headerChannel.handle || headerChannel.displayName }}</span>
          </span>
        </div>
        <div
          v-if="mode === 'photo' && photoPreviewPlatforms.length > 1"
          class="flex items-center gap-2 text-xs text-muted"
        >
          {{ t('photos.previewAs') }}
          <span
            class="inline-flex gap-0.5 rounded-lg bg-box p-0.5"
            role="group"
            :aria-label="t('photos.previewAs')"
          >
            <button
              v-for="p in photoPreviewPlatforms"
              :key="p"
              type="button"
              class="rounded-md px-2.5 py-1 text-xs"
              :class="photoPreviewPlatform === p ? 'bg-surface font-semibold text-fg shadow-card' : 'font-medium hover:text-fg'"
              :aria-pressed="photoPreviewPlatform === p"
              @click="photoPreviewPick = p"
            >{{ t(`platform.${p}`) }}</button>
          </span>
        </div>
        <ContentPhotoPreview
          v-if="mode === 'photo'"
          v-model:selected="photoSelected"
          :photos="photos"
          :platform="photoPreviewPlatform"
          :handle="photoPreviewChannel?.handle ?? photoPreviewChannel?.displayName ?? null"
          :caption="previewCaption"
          :time="previewChannel ? times[previewChannel.id] : null"
          @pos="(i, v) => photos[i] && (photos[i].pos = v)"
        />
        <ContentPhonePreview
          v-else
          :video-src="video ? videoPreview : null"
          :handle="previewChannel?.handle ?? previewChannel?.displayName ?? null"
          :caption="previewCaption"
          :title="previewTitle"
          :time="previewChannel ? times[previewChannel.id] : null"
        />
      </aside>
    </div>
    <UiModal
      v-model:open="leaveOpen"
      :title="t(busyUploading ? 'create.leaveUploadingTitle' : 'create.leaveTitle')"
    >
      <p class="text-sm text-muted">
        {{ t(busyUploading ? 'create.leaveUploadingBody' : 'create.leaveBody') }}
      </p>
      <div class="mt-5 flex justify-end gap-2">
        <UiButton @click="answerLeave(true)">
          {{ t('create.leaveConfirm') }}
        </UiButton>
        <UiButton
          variant="primary"
          @click="answerLeave(false)"
        >
          {{ t('create.leaveStay') }}
        </UiButton>
      </div>
    </UiModal>
  </div>
</template>
