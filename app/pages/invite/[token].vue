<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Landing page for workspace invites. Works both before and after sign-in.
definePageMeta({ layout: 'auth', auth: 'public' })
const { t, locale } = useI18n()
useHead({ title: t('invite.title') })
const route = useRoute()
const token = String(route.params.token)
const { state, refresh, logout } = useAuth()
const { parse } = useApiError()

interface InviteView { workspaceName: string, inviterName: string, email: string, role: 'owner' | 'editor', status: 'valid' | 'expired' | 'used', accountExists: boolean, signedInAs: string | null }
const { data, error: loadError } = await useFetch<InviteView>(`/api/invites/${token}`)

const name = ref('')
const password = ref('')
const fields = ref<Record<string, string>>({})
const error = ref('')
const loading = ref(false)
const turnstile = ref<{ getToken: () => Promise<string> }>()

const mode = computed(() => {
  const d = data.value
  if (!d || d.status !== 'valid') return 'invalid'
  if (d.signedInAs) return d.signedInAs === d.email ? 'join' : 'wrong'
  return d.accountExists ? 'login' : 'register'
})

async function accept() {
  error.value = ''
  fields.value = {}
  if (mode.value === 'register') {
    if (!name.value.trim()) fields.value.name = t('fieldErrors.required')
    if (!password.value) fields.value.password = t('fieldErrors.required')
    if (Object.keys(fields.value).length) return
  }
  loading.value = true
  try {
    const turnstileToken = mode.value === 'register' && turnstile.value ? await turnstile.value.getToken() : undefined
    await $fetch(`/api/invites/${token}/accept`, { method: 'POST', body: { name: name.value, password: password.value, locale: locale.value, turnstileToken } })
    await refresh()
    await navigateTo('/')
  }
  catch (err) {
    if (err instanceof Error && err.message === 'turnstile') error.value = t('apiErrors.turnstile_failed')
    else ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    loading.value = false
  }
}

async function switchAccount() {
  await logout()
  await navigateTo({ path: '/login', query: { next: route.fullPath } })
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <template v-if="loadError || mode === 'invalid'">
      <div class="flex flex-col gap-1">
        <h1>{{ t('invite.invalidTitle') }}</h1>
        <p class="text-muted">
          {{ data?.status === 'used' ? t('invite.used') : data?.status === 'expired' ? t('invite.expired') : t('invite.notFound') }}
        </p>
      </div>
      <UiButton
        :to="state?.user ? '/' : '/login'"
        icon="lucide:arrow-left"
      >
        {{ state?.user ? t('errors.backHome') : t('auth.backToLogin') }}
      </UiButton>
    </template>

    <template v-else-if="data">
      <div class="flex flex-col gap-1">
        <h1>{{ t('invite.heading', { workspace: data.workspaceName }) }}</h1>
        <p class="text-muted">
          {{ t('invite.from', { name: data.inviterName, role: t(`workspace.roles.${data.role}`) }) }}
        </p>
      </div>

      <UiBanner
        v-if="error"
        tone="bad"
      >
        {{ error }}
      </UiBanner>

      <template v-if="mode === 'join'">
        <p class="text-sm">
          {{ t('invite.joinAs', { email: data.email }) }}
        </p>
        <UiButton
          variant="primary"
          block
          :loading="loading"
          @click="accept"
        >
          {{ t('invite.join') }}
        </UiButton>
      </template>

      <template v-else-if="mode === 'wrong'">
        <UiBanner tone="warn">
          {{ t('invite.wrongAccount', { current: data.signedInAs, email: data.email }) }}
        </UiBanner>
        <UiButton
          block
          @click="switchAccount"
        >
          {{ t('invite.switchAccount') }}
        </UiButton>
      </template>

      <template v-else-if="mode === 'login'">
        <p class="text-sm">
          {{ t('invite.loginFirst', { email: data.email }) }}
        </p>
        <UiButton
          variant="primary"
          block
          :to="`/login?next=${encodeURIComponent(route.fullPath)}`"
        >
          {{ t('auth.signIn') }}
        </UiButton>
      </template>

      <form
        v-else
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="accept"
      >
        <p class="text-sm text-muted">
          {{ t('invite.createAccount') }}
        </p>
        <UiField :label="t('auth.email')">
          <template #default="{ id }">
            <UiInput
              :id="id"
              :model-value="data.email"
              type="email"
              autocomplete="username"
              disabled
            />
          </template>
        </UiField>
        <UiField
          :label="t('setup.name')"
          :error="fields.name"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="name"
              autocomplete="name"
              :placeholder="t('setup.namePlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('auth.password')"
          :hint="password ? undefined : t('setup.passwordHint')"
          :error="fields.password"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiPasswordInput
              :id="id"
              v-model="password"
              autocomplete="new-password"
              :placeholder="t('setup.passwordPlaceholder')"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
            <UiPasswordMeter
              v-if="!fields.password"
              :password="password"
              :email="data.email"
              :name="name"
            />
          </template>
        </UiField>
        <AuthTurnstile
          v-if="state?.turnstileSiteKey"
          ref="turnstile"
          :site-key="state.turnstileSiteKey"
        />
        <UiButton
          type="submit"
          variant="primary"
          block
          :loading="loading"
        >
          {{ t('invite.createAndJoin') }}
        </UiButton>
      </form>
    </template>
  </div>
</template>
