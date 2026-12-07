<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Test upload through the real flow to check that storage, CORS, and MP4 parsing work.
// The result is shown, then the test file is deleted right away.
const { t } = useI18n()
const { parse } = useApiError()
const { upload, remove, progress, uploading } = useVideoUpload()

const result = ref<UploadedVideo | null>(null)
const error = ref('')
const input = ref<HTMLInputElement>()
const PLATFORMS = ['youtube', 'instagram', 'tiktok', 'facebook', 'threads'] as const

async function pick(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  error.value = ''
  result.value = null
  try {
    result.value = await upload(file)
    await remove(result.value.id).catch(() => {})
  }
  catch (err) {
    error.value = err instanceof Error && err.message.startsWith('upload_')
      ? t('upload.errors.transfer')
      : parse(err).message
  }
  finally {
    if (input.value) input.value.value = ''
  }
}

const mb = (bytes: number) => (bytes / 1024 ** 2).toLocaleString(undefined, { maximumFractionDigits: 1 })
function reasonText(r: { code: string } & Record<string, string | number>) {
  return t(`upload.${r.code === 'facebook_page_video' ? 'notes' : 'reasons'}.${r.code}`, r)
}
</script>

<template>
  <AppSettingsPanel
    :title="t('upload.tryTitle')"
    :sub="t('upload.trySub')"
  >
    <div class="flex flex-wrap items-center gap-3">
      <input
        ref="input"
        type="file"
        accept="video/mp4"
        class="sr-only"
        :aria-label="t('upload.choose')"
        @change="pick"
      >
      <UiButton
        icon="lucide:upload"
        :loading="uploading"
        @click="input?.click()"
      >
        {{ t('upload.choose') }}
      </UiButton>
      <div
        v-if="uploading"
        class="flex min-w-48 flex-1 items-center gap-3"
        role="progressbar"
        :aria-valuenow="progress"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <span class="h-2 flex-1 overflow-hidden rounded-full bg-box">
          <span
            class="block h-full bg-accent transition-[width]"
            :style="{ width: `${progress}%` }"
          />
        </span>
        <span class="tech text-xs text-muted">{{ progress }}%</span>
      </div>
    </div>

    <UiBanner
      v-if="error"
      tone="bad"
    >
      {{ error }}
    </UiBanner>

    <div
      v-if="result"
      class="flex flex-col gap-3"
    >
      <UiBanner
        v-if="result.status === 'invalid'"
        tone="bad"
      >
        {{ t(`upload.invalid.${result.errorCode}`) }}
      </UiBanner>
      <dl
        v-if="result.info"
        class="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4"
      >
        <div>
          <dt class="text-xs text-muted">
            {{ t('upload.duration') }}
          </dt>
          <dd class="tech">
            {{ result.info.durationSec?.toFixed(1) ?? '?' }} {{ t('upload.seconds') }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted">
            {{ t('upload.resolution') }}
          </dt>
          <dd class="tech">
            {{ result.info.video ? `${result.info.video.width}×${result.info.video.height}` : '-' }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted">
            {{ t('upload.codec') }}
          </dt>
          <dd class="tech">
            {{ result.info.video?.codec ?? '-' }} / {{ result.info.audio?.codec ?? t('upload.noAudio') }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted">
            {{ t('upload.size') }}
          </dt>
          <dd class="tech">
            {{ mb(result.sizeBytes) }} MB
          </dd>
        </div>
      </dl>
      <ul
        v-if="result.checks"
        class="divide-y divide-line rounded-control border border-line"
      >
        <li
          v-for="p in PLATFORMS"
          :key="p"
          class="flex flex-wrap items-center gap-3 px-3 py-2"
        >
          <UiPlatformChip :platform="p" />
          <span
            class="flex items-center gap-1.5 text-sm"
            :class="result.checks[p]?.ok ? 'text-ok' : 'text-bad'"
          >
            <Icon
              :name="result.checks[p]?.ok ? 'lucide:circle-check' : 'lucide:circle-x'"
              class="size-4"
              aria-hidden="true"
            />
            {{ result.checks[p]?.ok ? t('upload.passes') : result.checks[p]?.reasons.map(reasonText).join(', ') }}
          </span>
          <span
            v-if="result.checks[p]?.ok && result.checks[p]?.notes?.length"
            class="text-xs text-muted"
          >
            {{ result.checks[p]?.notes?.map(reasonText).join(', ') }}
          </span>
        </li>
      </ul>
      <p class="text-xs text-muted">
        {{ t('upload.deleted') }}
      </p>
    </div>
  </AppSettingsPanel>
</template>
