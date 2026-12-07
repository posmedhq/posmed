<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import devId from '../../dev-i18n/id.json'
import devEn from '../../dev-i18n/en.json'

// Login layout preview, dev only. The real sign-in logic lives in feat/auth.
// The cloud variant shows Google and GitHub buttons (cloud edition only) and an email link (phase 2) as dummies.
// Once implemented, the Google logo has to use the official colored asset per Google's branding guidelines.
definePageMeta({ layout: 'auth' })
// Catalog text is loaded on this page only, so it stays out of the production translation files.
const { t } = useI18n({ useScope: 'local', messages: { id: { dev: devId }, en: { dev: devEn } }, missingWarn: false, fallbackWarn: false })
useHead({ title: t('auth.signIn') })
const email = ref('')
const password = ref('')
const remember = ref(false)
const cloud = ref(false)
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-1">
      <h1>{{ t('auth.signInTitle') }}</h1>
      <p class="text-muted">
        {{ t('app.tagline') }}
      </p>
    </div>

    <form
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent
    >
      <UiField :label="t('auth.email')">
        <template #default="{ id }">
          <UiInput
            :id="id"
            v-model="email"
            type="email"
            autocomplete="email"
            inputmode="email"
            :placeholder="t('auth.emailPlaceholder')"
          />
        </template>
      </UiField>
      <UiField :label="t('auth.password')">
        <template #default="{ id }">
          <UiPasswordInput
            :id="id"
            v-model="password"
            autocomplete="current-password"
            :placeholder="t('auth.passwordPlaceholder')"
          />
        </template>
      </UiField>
      <div class="flex items-center justify-between gap-3">
        <UiCheckbox
          v-model="remember"
          :label="t('auth.remember')"
        />
        <NuxtLink
          to="/dev/auth"
          class="shrink-0 text-sm font-medium text-accent hover:underline"
        >
          {{ t('auth.forgot') }}
        </NuxtLink>
      </div>
      <UiButton
        type="submit"
        variant="primary"
        block
      >
        {{ t('auth.signIn') }}
      </UiButton>
      <UiButton
        v-if="cloud"
        block
        icon="lucide:mail"
      >
        {{ t('auth.magicLink') }}
      </UiButton>
    </form>

    <template v-if="cloud">
      <div class="flex items-center gap-3 text-xs text-muted">
        <span class="h-px flex-1 bg-line" />
        {{ t('auth.or') }}
        <span class="h-px flex-1 bg-line" />
      </div>
      <div class="flex flex-col gap-2">
        <UiButton
          block
          icon="simple-icons:google"
        >
          {{ t('auth.google') }}
        </UiButton>
        <UiButton
          block
          icon="simple-icons:github"
        >
          {{ t('auth.github') }}
        </UiButton>
      </div>
    </template>

    <p class="text-center text-sm text-muted">
      {{ t('auth.noAccount') }}
      <NuxtLink
        to="/dev/auth"
        class="font-medium text-accent hover:underline"
      >
        {{ t('auth.register') }}
      </NuxtLink>
    </p>

    <div class="flex flex-col gap-1 rounded-control border border-dashed border-line p-3">
      <UiSwitch
        v-model="cloud"
        :label="t('dev.sample.previewCloud')"
      />
      <p class="text-xs text-muted">
        {{ t('dev.sample.previewCloudHint') }}
      </p>
    </div>

    <UiButton
      variant="ghost"
      size="sm"
      to="/dev/ui"
      icon="lucide:arrow-left"
    >
      {{ t('dev.title') }}
    </UiButton>
  </div>
</template>
