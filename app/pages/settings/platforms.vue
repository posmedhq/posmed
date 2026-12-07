<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Pengaturan › Platform: OAuth apps owned by the CE operator for Google, Meta, and TikTok.
// All platforms share one redirect URI. The social accounts themselves are connected from the Akun sosmed page.
import type { PlatformAppView, YouTubeQuotaView } from '~/components/settings/SettingsPlatformApp.vue'

const { t } = useI18n()
useHead({ title: t('settings.sections.platforms.title') })
const { workspace } = useAuth()
const toast = useToast()
const owner = computed(() => workspace.value?.role === 'owner')
const { data, refresh } = await useFetch<{ redirectUri: string, apps: Record<'google' | 'facebook' | 'instagram' | 'threads' | 'tiktok', PlatformAppView | null>, youtubeQuota: YouTubeQuotaView | null }>('/api/platforms')
const apps = ['google', 'facebook', 'instagram', 'threads', 'tiktok'] as const
// When nothing is filled in yet, open Google, since YouTube is the first one connected in Phase 1.
const firstOpen = computed(() => !data.value?.apps.google)

async function copyUri() {
  try {
    await navigator.clipboard.writeText(data.value?.redirectUri ?? '')
    toast.show(t('platformApps.uriCopied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}
</script>

<template>
  <AppSettingsPanel
    :title="t('settings.sections.platforms.title')"
    :sub="t('settings.sections.platforms.sub')"
    workspace-scope
  >
    <template #actions>
      <UiButton
        to="/accounts"
        icon="lucide:at-sign"
      >
        {{ t('platformApps.connectAccounts') }}
      </UiButton>
    </template>

    <UiBanner v-if="!owner">
      {{ t('settings.ownerOnly') }}
    </UiBanner>
    <p class="text-[13px] text-muted">
      {{ t('platformApps.intro') }}
    </p>

    <UiField
      :label="t('platformApps.redirectUri')"
      :hint="t('platformApps.redirectHint')"
    >
      <template #default="{ id, describedBy }">
        <div class="flex gap-2">
          <UiInput
            :id="id"
            :model-value="data?.redirectUri ?? ''"
            class="tech"
            readonly
            :aria-describedby="describedBy"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UiButton
            icon="lucide:copy"
            @click="copyUri"
          >
            {{ t('members.copy') }}
          </UiButton>
        </div>
      </template>
    </UiField>

    <div class="flex flex-col gap-2.5">
      <SettingsPlatformApp
        v-for="app in apps"
        :key="app"
        :app="app"
        :view="data?.apps[app] ?? null"
        :redirect-uri="data?.redirectUri"
        :owner="owner"
        :open="app === 'google' && firstOpen"
        :quota="app === 'google' ? data?.youtubeQuota : null"
        @saved="refresh"
      />
    </div>
  </AppSettingsPanel>
</template>
