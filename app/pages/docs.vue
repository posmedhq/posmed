<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Full API reference from /api/v1/openapi.json, rendered with Scalar. Scalar's assets are bundled, no CDN, and the
// features that call Scalar's services (fonts, telemetry, AI agent, MCP, proxy) are turned off so the page still
// works on a locked-down CE server. Step-by-step guides stay on the "Bantuan & API" page.
import '@scalar/api-reference/style.css'

definePageMeta({ auth: 'public', layout: false })
useHead({ title: 'Posmed API' })
const { t } = useI18n()
const { state } = useAuth()
// Back to the app for someone signed in, to the help page otherwise (it's public too).
const back = computed(() => state.value?.user ? '/' : '/help')

const ApiReference = defineAsyncComponent(() => import('@scalar/api-reference').then(m => m.ApiReference))

const configuration = {
  url: '/api/v1/openapi.json',
  theme: 'default' as const,
  layout: 'modern' as const,
  withDefaultFonts: false,
  telemetry: false,
  showDeveloperTools: 'never' as const,
  persistAuth: false,
  documentDownloadType: 'json' as const,
  agent: { disabled: true },
  mcp: { disabled: true },
  hiddenClients: { c: true, go: true, ruby: true, http: true, clojure: true, csharp: true, dart: true, fsharp: true, java: true, kotlin: true, objc: true, ocaml: true, powershell: true, r: true, rust: true, swift: true },
  metaData: { title: 'Posmed API' },
}
</script>

<template>
  <div
    class="min-h-dvh bg-white"
    style="--scalar-custom-header-height: 48px"
  >
    <!-- Scalar keeps its sidebar below this bar through --scalar-custom-header-height. -->
    <header class="sticky top-0 z-50 flex h-12 items-center gap-3 border-b border-gray-200 bg-white px-4">
      <NuxtLink
        :to="back"
        class="flex items-center gap-2"
      >
        <AppLogo
          :size="24"
          :with-name="false"
        />
        <span class="text-sm font-bold text-gray-900">Posmed</span>
      </NuxtLink>
      <span class="text-sm text-gray-400">/</span>
      <span class="text-sm text-gray-600">API</span>
      <NuxtLink
        :to="back"
        class="ml-auto inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-[#0b7a6b] hover:bg-gray-100"
      >
        <Icon
          name="lucide:arrow-left"
          class="size-4"
          aria-hidden="true"
        />
        {{ state?.user ? t('docs.backToApp') : t('docs.backToHelp') }}
      </NuxtLink>
    </header>
    <ClientOnly>
      <ApiReference :configuration="configuration" />
      <template #fallback>
        <p class="p-6 text-sm text-gray-500">
          Loading…
        </p>
      </template>
    </ClientOnly>
  </div>
</template>
