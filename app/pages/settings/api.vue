<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Pengaturan › API key: keys for the REST API, CLI, and MCP. Webhooks have their own page, calendar subscriptions live
// in Notifikasi.
// A full key is only shown once, right after creation. Owner only.
const { t, locale } = useI18n()
useHead({ title: t('settings.sections.api.title') })
const { workspace } = useAuth()
const { parse } = useApiError()
const toast = useToast()
const owner = computed(() => workspace.value?.role === 'owner')

interface KeyView { id: string, name: string, prefix: string, brandId: string | null, brandName: string | null, lastUsedAt: number | null, createdAt: number }
const { data, refresh } = await useFetch<{ keys: KeyView[] }>('/api/api-keys', { immediate: owner.value })
const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
const brandOptions = computed(() => [{ value: '', label: t('apiKeys.allBrands') }, ...(brandData.value?.brands ?? []).map(b => ({ value: b.id, label: b.name }))])

const name = ref('')
const brandId = ref('')
const fields = ref<Record<string, string>>({})
const creating = ref(false)
const created = ref<{ key: string, name: string } | null>(null)
// Creating a key happens in a modal. The full key is shown there once and goes away when the modal closes.
const createOpen = ref(false)
// Once the modal closes, the full key isn't kept anywhere on the page, the usage example included.
watch(createOpen, (open) => {
  if (!open) created.value = null
})
function openCreate() {
  name.value = ''
  brandId.value = ''
  fields.value = {}
  created.value = null
  createOpen.value = true
}
const origin = useRequestURL().origin
const example = computed(() => `curl -X POST ${origin}/api/v1/ingest \\\n  -H "Authorization: Bearer ${created.value?.key ?? 'pm_…'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"brand":"${brandData.value?.brands[0]?.slug ?? 'namabrand'}","upload_id":"…","idempotency_key":"video-2026-11-10","title":"…","text":"…"}'`)

async function create() {
  fields.value = {}
  creating.value = true
  try {
    const res = await $fetch<{ key: string }>('/api/api-keys' as string, { method: 'POST', body: { name: name.value, brandId: brandId.value } })
    created.value = { key: res.key, name: name.value }
    name.value = ''
    await refresh()
  }
  catch (err) {
    fields.value = parse(err).fields
  }
  finally {
    creating.value = false
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.show(t('apiKeys.copied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

const revoking = ref<KeyView | null>(null)
const revokeOpen = computed({
  get: () => !!revoking.value,
  set: (v) => {
    if (!v) revoking.value = null
  },
})
async function revoke() {
  if (!revoking.value) return
  try {
    await $fetch(`/api/api-keys/${revoking.value.id}` as string, { method: 'DELETE' })
    toast.show(t('apiKeys.revoked', { name: revoking.value.name }), 'ok')
    revoking.value = null
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
}
const when = (ms: number | null) => ms ? relativeTime(ms, locale.value) : t('apiKeys.never')
</script>

<template>
  <div class="flex flex-col gap-6">
    <AppSettingsPanel
      :title="t('settings.sections.api.title')"
      :sub="t('settings.sections.api.sub')"
      workspace-scope
    >
      <template
        v-if="owner"
        #actions
      >
        <UiButton
          variant="primary"
          icon="lucide:key-round"
          @click="openCreate"
        >
          {{ t('apiKeys.create') }}
        </UiButton>
      </template>
      <UiBanner v-if="!owner">
        {{ t('settings.ownerOnly') }}
      </UiBanner>
      <template v-else>
        <p class="text-[13px] text-muted">
          {{ t('apiKeys.intro') }}
        </p>
        <ul
          v-if="data?.keys.length"
          class="divide-y divide-line rounded-control border border-line"
        >
          <li
            v-for="k in data.keys"
            :key="k.id"
            class="flex flex-wrap items-center gap-3 px-3 py-2.5"
          >
            <Icon
              name="lucide:key-round"
              class="size-4 text-muted"
              aria-hidden="true"
            />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-sm font-medium">{{ k.name }}</span>
              <span class="truncate text-xs text-muted"><span class="tech">{{ k.prefix }}…</span> · {{ k.brandName ?? t('apiKeys.allBrands') }} · {{ t('apiKeys.lastUsed', { when: when(k.lastUsedAt) }) }}</span>
            </span>
            <UiButton
              size="sm"
              variant="ghost"
              icon="lucide:trash-2"
              @click="revoking = k"
            >
              {{ t('apiKeys.revoke') }}
            </UiButton>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('apiKeys.empty') }}
        </p>
      </template>
    </AppSettingsPanel>

    <AppSettingsPanel
      v-if="owner"
      :title="t('apiKeys.exampleTitle')"
      :sub="t('apiKeys.exampleSub')"
    >
      <ol class="flex list-decimal flex-col gap-1 pl-5 text-[13px] text-muted">
        <li>{{ t('apiKeys.step1') }}</li>
        <li>{{ t('apiKeys.step2') }}</li>
        <li>{{ t('apiKeys.step3') }}</li>
      </ol>
      <pre class="relative tech overflow-x-auto rounded-control border border-line bg-box/40 p-3 text-xs">{{ example }}</pre>
    </AppSettingsPanel>

    <UiModal
      v-model:open="createOpen"
      :title="t('apiKeys.create')"
    >
      <div
        v-if="created"
        class="flex flex-col gap-2"
      >
        <p class="text-[13px] font-medium">
          {{ t('apiKeys.createdNote', { name: created.name }) }}
        </p>
        <div class="flex gap-2">
          <UiInput
            :model-value="created.key"
            readonly
            class="tech text-xs"
            :aria-label="t('apiKeys.newKey')"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UiButton
            icon="lucide:copy"
            @click="copy(created.key)"
          >
            {{ t('members.copy') }}
          </UiButton>
        </div>
      </div>
      <form
        v-else
        id="api-key-form"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="create"
      >
        <UiField
          :label="t('apiKeys.name')"
          :error="fields.name"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="name"
              maxlength="60"
              :placeholder="t('apiKeys.namePlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField :label="t('apiKeys.scope')">
          <template #default="{ id }">
            <UiSelect
              :id="id"
              v-model="brandId"
              :options="brandOptions"
            />
          </template>
        </UiField>
      </form>
      <template #footer>
        <UiButton
          v-if="created"
          variant="primary"
          @click="createOpen = false"
        >
          {{ t('common.done') }}
        </UiButton>
        <template v-else>
          <UiButton @click="createOpen = false">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton
            type="submit"
            form="api-key-form"
            variant="primary"
            icon="lucide:key-round"
            :loading="creating"
          >
            {{ t('apiKeys.create') }}
          </UiButton>
        </template>
      </template>
    </UiModal>

    <UiModal
      v-model:open="revokeOpen"
      :title="t('apiKeys.revokeTitle', { name: revoking?.name ?? '' })"
    >
      {{ t('apiKeys.revokeBody') }}
      <template #footer>
        <UiButton @click="revoking = null">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          @click="revoke"
        >
          {{ t('apiKeys.revoke') }}
        </UiButton>
      </template>
    </UiModal>
  </div>
</template>
