<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Pengaturan › Penyimpanan: where videos and covers are kept until they publish. Required in CE.
// R2, S3, B2, and MinIO through the S3 API. Server disk is Docker only and doesn't show up on Workers.
const { t, locale } = useI18n()
useHead({ title: t('settings.sections.storage.title') })
const { workspace } = useAuth()
const { parse } = useApiError()
const toast = useToast()

type Driver = 'r2' | 's3' | 'b2' | 'minio' | 'local'
interface View {
  driver: Driver
  endpoint: string | null
  region: string | null
  bucket: string | null
  pathStyle: boolean
  accessKeyHint: string | null
  hasSecret: boolean
  status: 'untested' | 'ok' | 'error'
  lastError: string | null
  verifiedAt: number | null
  retentionDays: number | null
}
// pool: pool storage provided by the edition (the cloud), active while this team has no bucket of its own.
interface PoolView { active: boolean, usedBytes: number, storageMb: number | null, maxVideoMb: number | null }
const { data, refresh } = await useFetch<{ config: View | null, pool: PoolView | null, localAvailable: boolean, localRoot: string | null }>('/api/storage')
const pool = computed(() => data.value?.pool ?? null)
const poolPct = computed(() => pool.value?.storageMb ? Math.min(100, Math.round(pool.value.usedBytes / (pool.value.storageMb * 1024 * 1024) * 100)) : 0)
const mb = (bytes: number) => Math.round(bytes / (1024 * 1024))
const owner = computed(() => workspace.value?.role === 'owner')
const config = computed(() => data.value?.config ?? null)

// No config means nothing is selected yet, so it doesn't look like local storage is already in use.
const driver = ref<Driver | ''>(config.value?.driver ?? '')
// Plain endpoints show as an Account ID, endpoints with a jurisdiction (for example eu) show in full.
const savedR2 = config.value?.driver === 'r2' ? config.value.endpoint ?? '' : ''
const accountId = ref(/^https:\/\/[0-9a-f]{32}\.r2\./.test(savedR2) ? savedR2.slice(8, 40) : savedR2)
const region = ref(config.value?.region && config.value.region !== 'auto' ? config.value.region : '')
// Sample URLs live in variables because vue-tsc misreads static attributes containing // in this template.
const minioPlaceholder = 'https://minio.contoh.id'
const endpointUrl = ref(config.value?.driver === 'minio' ? config.value.endpoint ?? '' : '')
const bucket = ref(config.value?.bucket ?? '')
const pathStyle = ref(config.value?.pathStyle ?? true)
const accessKeyId = ref('')
const secretAccessKey = ref('')
const fields = ref<Record<string, string>>({})
const error = ref('')
const saving = ref(false)
const testing = ref(false)
interface TestResult { ok: boolean, steps: { step: string, ok: boolean }[], error: string | null, hint: string | null, corsPolicy: string | null }
const testResult = ref<TestResult | null>(null)

const drivers = computed(() => [
  { value: 'r2', label: 'Cloudflare R2' },
  { value: 's3', label: 'Amazon S3' },
  { value: 'b2', label: 'Backblaze B2' },
  { value: 'minio', label: t('storage.minio') },
  ...(data.value?.localAvailable ? [{ value: 'local', label: t('storage.local') }] : []),
])
const isS3 = computed(() => !!driver.value && driver.value !== 'local')
const savedSameDriver = computed(() => config.value?.driver === driver.value)

// Auto-delete videos once all their schedules are done. Empty means never delete, 0 means right after.
const RETENTION = [3, 7, 14, 30, 90]
const retention = ref(config.value?.retentionDays != null ? String(config.value.retentionDays) : '')
const retentionOptions = computed(() => [
  { value: '', label: t('storage.retention.never') },
  { value: '0', label: t('storage.retention.now') },
  ...RETENTION.map(d => ({ value: String(d), label: t('storage.retention.days', { n: d }) })),
])

// What the stored files are for: posts still waiting (or failed, kept for a retry) and posts that are done.
// The done part can be freed right away with the purge button.
const { data: usage, refresh: refreshUsage } = await useFetch<{ waiting: { count: number, bytes: number }, done: { count: number, bytes: number } }>('/api/storage/usage')
const usageTotal = computed(() => (usage.value?.waiting.bytes ?? 0) + (usage.value?.done.bytes ?? 0))
const pct = (n: number) => usageTotal.value ? `${Math.max(2, Math.round(n / usageTotal.value * 100))}%` : '0%'
const size = (b: number) => b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(0, Math.round(b / 1e6))} MB`
const purgeOpen = ref(false)
const purging = ref(false)
async function purge() {
  purging.value = true
  try {
    let total = 0
    for (let i = 0; i < 20; i++) {
      const res = await $fetch<{ deleted: number, remaining: boolean }>('/api/storage/purge', { method: 'POST' })
      total += res.deleted
      if (!res.remaining) break
    }
    toast.show(t('storage.retention.purged', { count: total }), 'ok')
    purgeOpen.value = false
    await refreshUsage()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    purging.value = false
  }
}
const savingRetention = ref(false)
async function saveRetention() {
  savingRetention.value = true
  try {
    await $fetch('/api/storage/retention', { method: 'PUT', body: { days: retention.value ? Number(retention.value) : null } })
    toast.show(t('storage.retention.saved'), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    savingRetention.value = false
  }
}

async function save() {
  error.value = ''
  fields.value = {}
  testResult.value = null
  saving.value = true
  try {
    await $fetch('/api/storage', {
      method: 'PUT',
      body: {
        driver: driver.value,
        accountId: accountId.value,
        region: region.value,
        endpoint: endpointUrl.value,
        bucket: bucket.value,
        pathStyle: pathStyle.value,
        accessKeyId: accessKeyId.value,
        secretAccessKey: secretAccessKey.value,
      },
    })
    accessKeyId.value = ''
    secretAccessKey.value = ''
    await refresh()
    toast.show(t('storage.saved'), 'ok')
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    saving.value = false
  }
}

async function test() {
  testing.value = true
  testResult.value = null
  try {
    // Plain string URL so TypeScript doesn't walk every Nitro route, which gets too deep here.
    testResult.value = await $fetch<TestResult>('/api/storage/test' as string, { method: 'POST' })
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    testing.value = false
  }
}

async function copyCors() {
  try {
    await navigator.clipboard.writeText(testResult.value?.corsPolicy ?? '')
    toast.show(t('storage.corsCopied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

const statusTone = computed(() => ({ ok: 'ok', error: 'bad', untested: 'neutral' } as const)[config.value?.status ?? 'untested'])
const verified = computed(() => config.value?.verifiedAt ? relativeTime(config.value.verifiedAt, locale.value) : '')
const fieldError = (name: string) => fields.value[name] || undefined
</script>

<template>
  <div class="flex flex-col gap-6">
    <AppSettingsPanel
      :title="t('settings.sections.storage.title')"
      :sub="t('settings.sections.storage.sub')"
      workspace-scope
    >
      <template #actions>
        <UiBadge
          v-if="config"
          :tone="statusTone"
        >
          {{ t(`storage.status.${config.status}`) }}
        </UiBadge>
      </template>

      <UiBanner v-if="!owner">
        {{ t('settings.ownerOnly') }}
      </UiBanner>
      <div
        v-if="pool?.active"
        class="flex flex-col gap-2 rounded-control border border-line bg-box/40 p-3"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
          <span class="font-medium">{{ t('storage.pool.title') }}</span>
          <span
            v-if="pool.storageMb"
            class="tech text-muted"
          >{{ t('storage.pool.used', { used: mb(pool.usedBytes), total: pool.storageMb }) }}</span>
        </div>
        <span
          v-if="pool.storageMb"
          class="h-2 overflow-hidden rounded-full bg-box"
          role="meter"
          :aria-valuenow="poolPct"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('storage.pool.title')"
        >
          <span
            class="block h-full"
            :class="poolPct >= 90 ? 'bg-bad' : poolPct >= 75 ? 'bg-warn' : 'bg-accent'"
            :style="{ width: `${poolPct}%` }"
          />
        </span>
        <span class="text-xs text-muted">
          {{ pool.maxVideoMb ? t('storage.pool.bodyMax', { max: pool.maxVideoMb }) : t('storage.pool.body') }}
        </span>
      </div>
      <UiBanner
        v-else-if="owner && !config"
        tone="warn"
      >
        {{ t('storage.required') }}
      </UiBanner>
      <UiBanner
        v-if="error"
        tone="bad"
      >
        {{ error }}
      </UiBanner>

      <form
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="save"
      >
        <UiField :label="t('storage.driver')">
          <template #default="{ id }">
            <UiSelect
              :id="id"
              v-model="driver"
              :options="drivers"
              :placeholder="t('storage.choose')"
              :disabled="!owner"
            />
          </template>
        </UiField>

        <template v-if="driver === 'local'">
          <UiBanner>
            {{ t('storage.localInfo', { dir: data?.localRoot ?? '.data/media' }) }}
          </UiBanner>
          <p class="text-xs text-muted">
            {{ t('storage.localWarn') }}
          </p>
        </template>

        <template v-else-if="driver">
          <UiField
            v-if="driver === 'r2'"
            :label="t('storage.accountId')"
            :hint="t('storage.accountIdHint')"
            :error="fieldError('accountId')"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="accountId"
                class="tech"
                placeholder="a7f1…d73f"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            v-if="driver === 'minio'"
            :label="t('storage.endpoint')"
            :hint="t('storage.endpointHint')"
            :error="fieldError('endpoint')"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="endpointUrl"
                class="tech"
                :placeholder="minioPlaceholder"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            v-if="driver === 's3' || driver === 'b2' || driver === 'minio'"
            :label="t('storage.region')"
            :hint="driver === 'minio' ? t('storage.regionMinioHint') : undefined"
            :optional="driver === 'minio'"
            :error="fieldError('region')"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="region"
                class="tech"
                :placeholder="driver === 'b2' ? 'us-west-004' : 'ap-southeast-3'"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            :label="t('storage.bucket')"
            :error="fieldError('bucket')"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="bucket"
                class="tech"
                placeholder="posmed-media"
                :disabled="!owner"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UiField
              :label="t('storage.accessKey')"
              :hint="savedSameDriver && config?.accessKeyHint ? t('storage.keepHint', { hint: config.accessKeyHint }) : undefined"
              :error="fieldError('accessKeyId')"
            >
              <template #default="{ id, invalid, describedBy }">
                <UiInput
                  :id="id"
                  v-model="accessKeyId"
                  class="tech"
                  autocomplete="off"
                  :placeholder="savedSameDriver && config?.accessKeyHint ? config.accessKeyHint : ''"
                  :disabled="!owner"
                  :invalid="invalid"
                  :aria-describedby="describedBy"
                />
              </template>
            </UiField>
            <UiField
              :label="t('storage.secretKey')"
              :hint="savedSameDriver && config?.hasSecret ? t('storage.keepSecretHint') : undefined"
              :error="fieldError('secretAccessKey')"
            >
              <template #default="{ id, invalid, describedBy }">
                <UiPasswordInput
                  :id="id"
                  v-model="secretAccessKey"
                  autocomplete="off"
                  :placeholder="savedSameDriver && config?.hasSecret ? '••••••••' : ''"
                  :disabled="!owner"
                  :invalid="invalid"
                  :aria-describedby="describedBy"
                />
              </template>
            </UiField>
          </div>
          <UiCheckbox
            v-if="driver === 'minio'"
            v-model="pathStyle"
            :label="t('storage.pathStyle')"
            :disabled="!owner"
          />
          <p
            v-if="isS3"
            class="text-xs text-muted"
          >
            {{ t('storage.secretNote') }}
          </p>
        </template>

        <div
          v-if="owner"
          class="flex flex-wrap gap-2"
        >
          <UiButton
            type="submit"
            variant="primary"
            :loading="saving"
            :disabled="!driver"
          >
            {{ t('common.save') }}
          </UiButton>
          <UiButton
            v-if="config"
            icon="lucide:activity"
            :loading="testing"
            @click="test"
          >
            {{ t('storage.test') }}
          </UiButton>
        </div>
      </form>

      <div
        v-if="testResult"
        class="flex flex-col gap-2 rounded-control border p-3"
        :class="testResult.ok ? 'border-ok/40 bg-ok-bg' : 'border-bad/40 bg-bad-bg'"
        role="status"
      >
        <ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <li
            v-for="s in testResult.steps"
            :key="s.step"
            class="flex items-center gap-1.5"
          >
            <Icon
              :name="s.ok ? 'lucide:circle-check' : 'lucide:circle-x'"
              class="size-4"
              :class="s.ok ? 'text-ok' : 'text-bad'"
              aria-hidden="true"
            />
            {{ t(`storage.steps.${s.step}`) }}
          </li>
        </ul>
        <p
          v-if="testResult.hint"
          class="text-sm"
        >
          {{ t(`storage.errors.${testResult.hint}`) }}
        </p>
        <p
          v-if="testResult.error"
          class="tech text-xs break-all text-bad"
        >
          {{ testResult.error }}
        </p>
        <div
          v-if="testResult.corsPolicy"
          class="flex flex-col gap-2"
        >
          <pre class="relative tech overflow-x-auto rounded-control border border-line bg-surface p-3 text-xs">{{ testResult.corsPolicy }}</pre>
          <div>
            <UiButton
              size="sm"
              icon="lucide:copy"
              @click="copyCors"
            >
              {{ t('members.copy') }}
            </UiButton>
          </div>
        </div>
      </div>
      <p
        v-else-if="config?.status === 'ok' && verified"
        class="text-xs text-muted"
      >
        {{ t('storage.verified', { time: verified }) }}
      </p>
      <p
        v-else-if="config?.status === 'error' && config.lastError"
        class="tech text-xs break-all text-bad"
      >
        {{ config.lastError }}
      </p>
    </AppSettingsPanel>
    <AppSettingsPanel
      v-if="config"
      :title="t('storage.retention.title')"
      :sub="t('storage.retention.sub')"
      workspace-scope
    >
      <form
        class="flex flex-wrap items-end gap-2"
        @submit.prevent="saveRetention"
      >
        <UiField :label="t('storage.retention.label')">
          <template #default="{ id }">
            <div class="w-56">
              <UiSelect
                :id="id"
                v-model="retention"
                :options="retentionOptions"
                :disabled="!owner"
              />
            </div>
          </template>
        </UiField>
        <UiButton
          v-if="owner"
          type="submit"
          variant="primary"
          :loading="savingRetention"
        >
          {{ t('common.save') }}
        </UiButton>
      </form>
      <p class="text-xs text-muted">
        {{ t('storage.retention.note') }}
      </p>
      <div
        v-if="usage && usageTotal > 0"
        class="flex flex-col gap-2 border-t border-line pt-4"
      >
        <p class="text-[13px] font-medium">
          {{ t('storage.retention.usageTitle') }}
        </p>
        <div class="flex h-2 overflow-hidden rounded-full bg-box">
          <div
            class="bg-accent"
            :style="{ width: pct(usage.waiting.bytes) }"
          />
          <div
            class="bg-muted/40"
            :style="{ width: pct(usage.done.bytes) }"
          />
        </div>
        <div class="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          <span class="flex items-center gap-1.5"><span class="size-2 rounded-full bg-accent" />{{ t('storage.retention.waiting') }} · {{ size(usage.waiting.bytes) }}</span>
          <span class="flex items-center gap-1.5"><span class="size-2 rounded-full bg-muted/40" />{{ t('storage.retention.done') }} · {{ size(usage.done.bytes) }}</span>
        </div>
        <div
          v-if="usage.done.count > 0"
          class="mt-1 flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-xs text-muted">
            {{ t('storage.retention.usageNote', { count: usage.done.count }) }}
          </p>
          <UiButton
            v-if="owner"
            size="sm"
            icon="lucide:hard-drive"
            @click="purgeOpen = true"
          >
            {{ t('storage.retention.purge') }}
          </UiButton>
        </div>
      </div>
    </AppSettingsPanel>
    <UiModal
      v-model:open="purgeOpen"
      :title="t('storage.retention.purgeTitle')"
    >
      <p class="text-sm">
        {{ t('storage.retention.purgeBody') }}
      </p>
      <template #footer>
        <UiButton @click="purgeOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          :loading="purging"
          @click="purge"
        >
          {{ t('storage.retention.purge') }}
        </UiButton>
      </template>
    </UiModal>
    <SettingsTryUpload v-if="config?.status === 'ok'" />
  </div>
</template>
