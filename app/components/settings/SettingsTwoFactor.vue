<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Two-step verification (TOTP). Flow: Enable, scan the QR or type the code manually, enter code and password,
// then save the backup codes, which are shown only once. Disabling and regenerating backup codes need the password.
const { t, locale } = useI18n()
const { user } = useAuth()
const { parse } = useApiError()
const toast = useToast()

interface Status { enabled: boolean, enabledAt: number | null, backupCodesLeft: number }
const { data: status, refresh } = await useFetch<Status>('/api/account/2fa')

type Step = 'idle' | 'scan' | 'codes'
const step = ref<Step>('idle')
const qrSvg = ref('')
const secret = ref('')
const code = ref('')
const password = ref('')
const backupCodes = ref<string[]>([])
const fields = ref<Record<string, string>>({})
const error = ref('')
const loading = ref(false)

// Secret is grouped in fours so it's easier to type by hand.
const secretGroups = computed(() => secret.value.match(/.{1,4}/g)?.join(' ') ?? '')

async function start() {
  error.value = ''
  loading.value = true
  try {
    const res = await $fetch<{ uri: string, secret: string }>('/api/account/2fa/setup', { method: 'POST' })
    // QR is generated in the browser so the library stays out of the server bundle.
    const { renderSVG } = await import('uqr')
    qrSvg.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSVG(res.uri, { border: 1 }))}`
    secret.value = res.secret
    code.value = ''
    password.value = ''
    fields.value = {}
    step.value = 'scan'
  }
  catch (err) {
    error.value = parse(err).message
  }
  finally {
    loading.value = false
  }
}

async function enable() {
  error.value = ''
  fields.value = {}
  if (!code.value.trim()) fields.value.code = t('fieldErrors.required')
  if (!password.value) fields.value.password = t('fieldErrors.required')
  if (Object.keys(fields.value).length) return
  loading.value = true
  try {
    const res = await $fetch<{ backupCodes: string[] }>('/api/account/2fa/enable', { method: 'POST', body: { code: code.value, password: password.value } })
    backupCodes.value = res.backupCodes
    step.value = 'codes'
    await refresh()
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    loading.value = false
  }
}

function finish() {
  step.value = 'idle'
  backupCodes.value = []
  toast.show(t('twoFactor.enabledToast'), 'ok')
}

async function copyCodes() {
  try {
    await navigator.clipboard.writeText(backupCodes.value.join('\n'))
    toast.show(t('twoFactor.codesCopied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

function downloadCodes() {
  const text = [t('twoFactor.fileTitle', { email: user.value?.email ?? '' }), '', ...backupCodes.value, '', t('twoFactor.fileNote')].join('\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: 'posmed-kode-cadangan.txt' })
  a.click()
  URL.revokeObjectURL(url)
}

// Actions that need password confirmation: disable 2FA or regenerate backup codes.
const confirmAction = ref<'disable' | 'regenerate' | null>(null)
const confirmPassword = ref('')
const confirmError = ref('')

function ask(action: 'disable' | 'regenerate') {
  confirmAction.value = action
  confirmPassword.value = ''
  confirmError.value = ''
}

async function confirm() {
  confirmError.value = ''
  if (!confirmPassword.value) {
    confirmError.value = t('fieldErrors.required')
    return
  }
  loading.value = true
  try {
    if (confirmAction.value === 'disable') {
      await $fetch('/api/account/2fa/disable', { method: 'POST', body: { password: confirmPassword.value } })
      toast.show(t('twoFactor.disabledToast'), 'ok')
    }
    else {
      const res = await $fetch<{ backupCodes: string[] }>('/api/account/2fa/backup-codes', { method: 'POST', body: { password: confirmPassword.value } })
      backupCodes.value = res.backupCodes
      step.value = 'codes'
    }
    confirmAction.value = null
    await refresh()
  }
  catch (err) {
    const parsed = parse(err)
    confirmError.value = parsed.fields.password ?? parsed.message
  }
  finally {
    loading.value = false
  }
}

const confirmOpen = computed({
  get: () => confirmAction.value !== null,
  set: (value: boolean) => {
    if (!value) confirmAction.value = null
  },
})
const since = computed(() => status.value?.enabledAt ? new Date(status.value.enabledAt).toLocaleDateString(locale.value, { day: 'numeric', month: 'long', year: 'numeric' }) : '')
</script>

<template>
  <AppSettingsPanel
    :title="t('settings.twoFactor.title')"
    :sub="t('settings.twoFactor.sub')"
  >
    <UiBanner
      v-if="error"
      tone="bad"
    >
      {{ error }}
    </UiBanner>

    <!-- Backup codes, shown once after enabling or regenerating. -->
    <div
      v-if="step === 'codes'"
      class="flex flex-col gap-3"
    >
      <UiBanner tone="warn">
        {{ t('twoFactor.codesWarning') }}
      </UiBanner>
      <ul class="tech grid grid-cols-2 gap-2 rounded-control border border-line bg-box p-3 text-sm sm:grid-cols-5">
        <li
          v-for="c in backupCodes"
          :key="c"
        >
          {{ c }}
        </li>
      </ul>
      <div class="flex flex-wrap gap-2">
        <UiButton
          icon="lucide:copy"
          @click="copyCodes"
        >
          {{ t('twoFactor.copyCodes') }}
        </UiButton>
        <UiButton
          icon="lucide:download"
          @click="downloadCodes"
        >
          {{ t('twoFactor.downloadCodes') }}
        </UiButton>
        <UiButton
          variant="primary"
          @click="finish"
        >
          {{ t('twoFactor.saved') }}
        </UiButton>
      </div>
    </div>

    <!-- Scan the QR, then confirm with code and password. -->
    <div
      v-else-if="step === 'scan'"
      class="flex flex-col gap-4 sm:flex-row sm:items-start"
    >
      <div class="flex shrink-0 flex-col items-center gap-2">
        <img
          :src="qrSvg"
          :alt="t('twoFactor.qrLabel')"
          class="size-44 rounded-control border border-line bg-white p-1"
        >
        <p class="max-w-44 text-center text-xs text-muted">
          {{ t('twoFactor.manual') }}
        </p>
        <code class="tech max-w-44 text-center text-xs break-all">{{ secretGroups }}</code>
      </div>
      <form
        class="flex min-w-0 flex-1 flex-col gap-4"
        novalidate
        @submit.prevent="enable"
      >
        <ol class="list-decimal pl-4 text-sm text-muted">
          <li>{{ t('twoFactor.step1') }}</li>
          <li>{{ t('twoFactor.step2') }}</li>
        </ol>
        <UiField
          :label="t('twoFactor.code')"
          :error="fields.code"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="code"
              class="tech"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="7"
              placeholder="123 456"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('settings.currentPassword')"
          :error="fields.password"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiPasswordInput
              :id="id"
              v-model="password"
              autocomplete="current-password"
              :placeholder="t('settings.currentPasswordPlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <div class="flex flex-wrap gap-2">
          <UiButton
            type="submit"
            variant="primary"
            :loading="loading"
          >
            {{ t('twoFactor.enable') }}
          </UiButton>
          <UiButton
            variant="ghost"
            @click="step = 'idle'"
          >
            {{ t('common.cancel') }}
          </UiButton>
        </div>
      </form>
    </div>

    <!-- Status. -->
    <template v-else>
      <div
        v-if="status?.enabled"
        class="flex flex-wrap items-center gap-3"
      >
        <UiBadge tone="ok">
          {{ t('twoFactor.on') }}
        </UiBadge>
        <p class="flex-1 text-sm text-muted">
          {{ t('twoFactor.onSince', { date: since }) }} · {{ t('twoFactor.codesLeft', { n: status.backupCodesLeft }) }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            @click="ask('regenerate')"
          >
            {{ t('twoFactor.regenerate') }}
          </UiButton>
          <UiButton
            size="sm"
            variant="danger"
            @click="ask('disable')"
          >
            {{ t('twoFactor.disable') }}
          </UiButton>
        </div>
      </div>
      <div
        v-else
        class="flex flex-wrap items-center gap-3"
      >
        <p class="flex-1 text-sm text-muted">
          {{ t('twoFactor.offBody') }}
        </p>
        <UiButton
          variant="primary"
          icon="lucide:shield-check"
          :loading="loading"
          @click="start"
        >
          {{ t('twoFactor.start') }}
        </UiButton>
      </div>
    </template>

    <UiModal
      v-model:open="confirmOpen"
      :title="confirmAction === 'disable' ? t('twoFactor.disableTitle') : t('twoFactor.regenerateTitle')"
    >
      <form
        id="mfa-confirm"
        class="flex flex-col gap-3"
        novalidate
        @submit.prevent="confirm"
      >
        <p class="text-sm text-muted">
          {{ confirmAction === 'disable' ? t('twoFactor.disableBody') : t('twoFactor.regenerateBody') }}
        </p>
        <UiField
          :label="t('settings.currentPassword')"
          :error="confirmError || undefined"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiPasswordInput
              :id="id"
              v-model="confirmPassword"
              autocomplete="current-password"
              :placeholder="t('settings.currentPasswordPlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
      </form>
      <template #footer>
        <UiButton @click="confirmAction = null">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          type="submit"
          form="mfa-confirm"
          :variant="confirmAction === 'disable' ? 'danger' : 'primary'"
          :loading="loading"
        >
          {{ confirmAction === 'disable' ? t('twoFactor.disable') : t('twoFactor.regenerate') }}
        </UiButton>
      </template>
    </UiModal>
  </AppSettingsPanel>
</template>
