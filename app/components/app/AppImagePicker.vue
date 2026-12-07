<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Round photo with Upload or Replace and Remove buttons. The photo is downscaled in the browser, then emitted via
// the change event as a data URL. Saving it is up to the parent.
const props = defineProps<{ name: string, src?: string | null, busy?: boolean, disabled?: boolean, fallback?: 'initials' | 'posmed' }>()
const emit = defineEmits<{ change: [dataUrl: string], remove: [] }>()
const { t } = useI18n()
const toast = useToast()
const input = ref<HTMLInputElement>()
const working = ref(false)

async function pick(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  working.value = true
  try {
    emit('change', await resizeImageToDataUrl(file))
  }
  catch (err) {
    const code = err instanceof Error ? err.message : 'image_unreadable'
    toast.show(t(`imagePicker.errors.${['image_type', 'image_too_large'].includes(code) ? code : 'image_unreadable'}`), 'bad')
  }
  finally {
    working.value = false
    if (input.value) input.value.value = ''
  }
}
const loading = computed(() => props.busy || working.value)
</script>

<template>
  <div class="flex flex-wrap items-center gap-4">
    <UiAvatar
      :name="name || '?'"
      :src="src ?? undefined"
      :fallback="fallback"
      size="xl"
    />
    <div class="flex flex-col gap-1.5">
      <div class="flex flex-wrap gap-2">
        <UiButton
          size="sm"
          icon="lucide:upload"
          :loading="loading"
          :disabled="disabled"
          @click="input?.click()"
        >
          {{ src ? t('imagePicker.change') : t('imagePicker.upload') }}
        </UiButton>
        <UiButton
          v-if="src"
          size="sm"
          variant="ghost"
          icon="lucide:trash-2"
          :disabled="disabled || loading"
          @click="emit('remove')"
        >
          {{ t('imagePicker.remove') }}
        </UiButton>
      </div>
      <p class="text-xs text-muted">
        {{ t('imagePicker.hint') }}
      </p>
    </div>
    <input
      ref="input"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="pick"
    >
  </div>
</template>
