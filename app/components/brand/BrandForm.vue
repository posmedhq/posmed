<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// "Brand baru" and "Edit brand" share one modal: name, time zone, accounts with publish times,
// then the API ID under Lanjutan.
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ brand?: BrandView | null, channels: ChannelView[] }>()
const emit = defineEmits<{ saved: [brand: BrandView] }>()
const { t } = useI18n()
const { workspace } = useAuth()
const { parse } = useApiError()
const toast = useToast()

const name = ref('')
const timezone = ref('Asia/Jakarta')
const slug = ref('')
const picked = ref<Record<string, boolean>>({})
const times = ref<Record<string, string>>({})
const fields = ref<Record<string, string>>({})
const error = ref('')
const saving = ref(false)
// undefined means the logo is unchanged, a string is a new logo (data URL), null means the logo was removed.
const pendingLogo = ref<string | null | undefined>(undefined)
const logoPreview = computed(() => pendingLogo.value === undefined ? props.brand?.logoUrl ?? null : pendingLogo.value)
const zones = computed(() => timezoneOptions(timezone.value))
const editing = computed(() => !!props.brand)

// Accounts already in the brand come first in their saved order, the rest follow.
const rows = computed(() => {
  const order = props.brand?.channels.map(c => c.id) ?? []
  return [...props.channels].sort((a, b) => {
    const ia = order.indexOf(a.id)
    const ib = order.indexOf(b.id)
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
  })
})

function reset() {
  const b = props.brand
  name.value = b?.name ?? ''
  timezone.value = b?.timezone ?? workspace.value?.timezone ?? 'Asia/Jakarta'
  slug.value = b?.slug ?? ''
  picked.value = Object.fromEntries(props.channels.map(c => [c.id, b ? b.channels.some(x => x.id === c.id) : props.channels.length === 1]))
  times.value = Object.fromEntries(props.channels.map(c => [c.id, b?.channels.find(x => x.id === c.id)?.defaultTime ?? BRAND_DEFAULT_TIMES[c.platform]]))
  fields.value = {}
  error.value = ''
  pendingLogo.value = undefined
}
watch(open, (v) => {
  if (v) reset()
}, { immediate: true })

async function save() {
  fields.value = {}
  error.value = ''
  saving.value = true
  try {
    const body = {
      name: name.value,
      timezone: timezone.value,
      slug: slug.value.trim() || undefined,
      channels: rows.value.filter(c => picked.value[c.id]).map(c => ({ channelId: c.id, defaultTime: times.value[c.id] })),
    }
    const res = props.brand
      ? await $fetch<{ brand: BrandView }>(`/api/brands/${props.brand.id}` as string, { method: 'PATCH', body })
      : await $fetch<{ brand: BrandView }>('/api/brands' as string, { method: 'POST', body })
    // The logo is saved after the brand exists, since a new brand has no ID until it's saved.
    if (typeof pendingLogo.value === 'string') {
      const { logoUrl } = await $fetch<{ logoUrl: string }>(`/api/brands/${res.brand.id}/logo` as string, { method: 'PUT', body: { image: pendingLogo.value } })
      res.brand.logoUrl = logoUrl
    }
    else if (pendingLogo.value === null && res.brand.logoUrl) {
      await $fetch(`/api/brands/${res.brand.id}/logo` as string, { method: 'DELETE' })
      res.brand.logoUrl = null
    }
    toast.show(t(props.brand ? 'brands.updated' : 'brands.created', { name: res.brand.name }), 'ok')
    open.value = false
    emit('saved', res.brand)
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    wide
    :title="editing ? t('brands.editTitle') : t('brands.newTitle')"
  >
    <form
      id="brand-form"
      class="flex flex-col gap-4 text-fg"
      novalidate
      @submit.prevent="save"
    >
      <p class="text-[13px] text-muted">
        {{ editing ? t('brands.editNote') : t('brands.newNote') }}
      </p>
      <UiBanner
        v-if="error"
        tone="bad"
      >
        {{ error }}
      </UiBanner>
      <div class="flex flex-col gap-1.5">
        <span class="text-[13px] font-medium">{{ t('brands.logo') }}</span>
        <AppImagePicker
          :name="name || '?'"
          :src="logoPreview"
          @change="pendingLogo = $event"
          @remove="pendingLogo = null"
        />
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <UiField
          :label="t('brands.name')"
          :error="fields.name"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="name"
              maxlength="60"
              :placeholder="t('brands.namePlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('workspace.timezone')"
          :error="fields.timezone"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiSelect
              :id="id"
              v-model="timezone"
              :options="zones"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
      </div>

      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1.5 text-[13px] font-medium">
          {{ t('brands.accountsAndTimes') }}
        </legend>
        <ul class="divide-y divide-line rounded-control border border-line">
          <li
            v-for="c in rows"
            :key="c.id"
            class="flex flex-wrap items-center gap-3 px-3 py-1.5"
          >
            <UiCheckbox
              v-model="picked[c.id]"
              class="min-w-0 flex-1"
              :label="c.displayName"
            />
            <span class="truncate text-xs text-muted">{{ c.handle ?? '' }}</span>
            <UiPlatformChip
              :platform="c.platform"
              compact
            />
            <div class="w-32 shrink-0">
              <UiTimeInput
                v-model="times[c.id]"
                size="sm"
                class="tech"
                :disabled="!picked[c.id]"
                :aria-label="t('brands.timeFor', { name: c.displayName })"
              />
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
        <p class="text-xs text-muted">
          {{ t('brands.multiBrandNote') }}
        </p>
      </fieldset>

      <details class="group">
        <summary class="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium [&::-webkit-details-marker]:hidden">
          <Icon
            name="lucide:chevron-right"
            class="size-4 transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
          {{ t('brands.advanced') }}
        </summary>
        <div class="mt-3">
          <UiField
            :label="t('brands.slug')"
            :hint="t('brands.slugHint')"
            :error="fields.slug"
            optional
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="slug"
                class="tech"
                maxlength="40"
                :placeholder="brandSlugPreview(name)"
                :invalid="invalid"
                :aria-describedby="describedBy"
                @input="slug = slug.toLowerCase().replace(/[^a-z0-9]/g, '')"
              />
            </template>
          </UiField>
        </div>
      </details>
    </form>
    <template #footer>
      <UiButton @click="open = false">
        {{ t('common.cancel') }}
      </UiButton>
      <UiButton
        type="submit"
        form="brand-form"
        variant="primary"
        :loading="saving"
      >
        {{ editing ? t('brands.saveChanges') : t('brands.save') }}
      </UiButton>
    </template>
  </UiModal>
</template>
