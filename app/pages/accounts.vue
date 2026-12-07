<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Social accounts connected to the team: YouTube, Facebook, Instagram, and TikTok.
// OAuth results come back from the callback as ?oauth=<code>, get shown once, then are removed from the URL.
const { t, te } = useI18n()
useHead({ title: t('nav.accounts') })
const route = useRoute()
const router = useRouter()
const { workspace } = useAuth()
const { locale } = useI18n()
const DAY = 86_400_000
const needsReconnect = (c: ChannelView) => c.status !== 'active' || (!!c.reauthBy && c.reauthBy - Date.now() <= 14 * DAY)
const reauthTone = (at: number) => at - Date.now() <= 3 * DAY ? 'text-bad font-medium' : at - Date.now() <= 14 * DAY ? 'text-warn font-medium' : 'text-muted'
const { parse } = useApiError()
const toast = useToast()
const owner = computed(() => workspace.value?.role === 'owner')

const [{ data, refresh }, { data: platforms }] = await Promise.all([
  useFetch<{ channels: ChannelView[] }>('/api/channels'),
  useFetch<{ apps: Record<string, { status: string, configId?: string | null } | null> }>('/api/platforms'),
])
const channels = computed(() => data.value?.channels ?? [])
// YouTube needs a Google app, Facebook and Instagram need a unified login config_id, TikTok only needs its app.
type Provider = 'youtube' | 'facebook' | 'instagram' | 'tiktok'
const ready = (p: string) => p === 'youtube'
  ? !!platforms.value?.apps.google
  : p === 'tiktok' ? !!platforms.value?.apps.tiktok : !!platforms.value?.apps[p]?.configId
// Connect button for each platform whose app is configured.
const connectable = computed(() => (['facebook', 'instagram', 'tiktok', 'youtube'] as const).filter(ready))
const CONNECT_ICON = { youtube: ['simple-icons:youtube', 'text-yt'], facebook: ['simple-icons:facebook', 'text-fb'], instagram: ['simple-icons:instagram', 'text-ig'], tiktok: ['simple-icons:tiktok', 'text-tt'] } as const

const result = ref('')
onMounted(() => {
  const code = typeof route.query.oauth === 'string' ? route.query.oauth : ''
  if (!code) return
  result.value = te(`channels.oauth.${code}`) ? code : 'failed'
  const { oauth: _, ...rest } = route.query
  router.replace({ query: rest })
})
const resultTone = computed(() => result.value === 'connected' ? 'ok' : result.value === 'denied' || result.value === 'connected_some' ? 'warn' : 'bad')

const connecting = ref<'' | Provider>('')
async function connect(provider: Provider) {
  connecting.value = provider
  try {
    const { url } = provider === 'youtube' || provider === 'tiktok'
      ? await $fetch<{ url: string }>(`/api/oauth/${provider}/start` as string, { method: 'POST' })
      : await $fetch<{ url: string }>('/api/oauth/meta/start' as string, { method: 'POST', body: { target: provider } })
    window.location.href = url
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
    connecting.value = ''
  }
}

const removing = ref<ChannelView | null>(null)
const removeOpen = computed({
  get: () => !!removing.value,
  set: (v) => {
    if (!v) removing.value = null
  },
})
const removeBusy = ref(false)
async function disconnect() {
  if (!removing.value) return
  removeBusy.value = true
  try {
    await $fetch(`/api/channels/${removing.value.id}` as string, { method: 'DELETE' })
    toast.show(t('channels.disconnected', { name: removing.value.displayName }), 'ok')
    removing.value = null
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    removeBusy.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>{{ t('nav.accounts') }}</h1>
      <div
        v-if="owner"
        class="flex flex-wrap gap-2"
      >
        <UiButton
          v-for="p in connectable"
          :key="p"
          :icon="CONNECT_ICON[p][0]"
          :icon-class="CONNECT_ICON[p][1]"
          :loading="connecting === p"
          :disabled="!!connecting"
          @click="connect(p)"
        >
          {{ t('channels.connect', { platform: t(`platform.${p}`) }) }}
        </UiButton>
      </div>
    </div>

    <UiBanner
      v-if="result"
      :tone="resultTone"
    >
      {{ t(`channels.oauth.${result}`) }}
    </UiBanner>
    <UiBanner
      v-if="owner && !connectable.length"
      tone="warn"
    >
      {{ t('channels.needPlatform') }}
      <NuxtLink
        to="/settings/platforms"
        class="font-semibold underline"
      >
        {{ t('channels.openPlatform') }}
      </NuxtLink>
    </UiBanner>

    <UiCard :padded="false">
      <UiEmpty
        v-if="!channels.length"
        illustration="accounts"
        :title="t('channels.emptyTitle')"
        :description="owner ? t('channels.emptyBody') : t('channels.emptyMember')"
      />
      <ul
        v-else
        class="divide-y divide-line"
      >
        <li
          v-for="c in channels"
          :key="c.id"
          class="flex flex-wrap items-center gap-3 p-4"
        >
          <UiAvatar
            :name="c.displayName"
            :src="c.avatarUrl ?? undefined"
          />
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-sm font-semibold">{{ c.displayName }}</span>
            <!-- Handle and, in the last 14 days, the reconnect deadline share the second line, so a row is never
                 taller than two lines next to its avatar. Orange, then red in the last 3 days. -->
            <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              <span class="truncate">{{ c.handle ?? c.externalId }}</span>
              <template v-if="c.status === 'active' && c.reauthBy && c.reauthBy - Date.now() <= 14 * DAY">
                <span aria-hidden="true">·</span>
                <span
                  class="flex shrink-0 items-center gap-1"
                  :class="reauthTone(c.reauthBy)"
                >
                  <Icon
                    name="lucide:clock"
                    class="size-3.5"
                    aria-hidden="true"
                  />
                  {{ t('channels.reauthBy', { when: formatWhen(c.reauthBy, workspace?.timezone ?? 'Asia/Jakarta', locale) }) }}
                </span>
              </template>
            </span>
          </div>
          <span class="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted">
            <template v-if="c.brands.length">
              <NuxtLink
                v-for="(b, i) in c.brands"
                :key="b.id"
                :to="`/brand/${b.id}`"
                class="font-medium text-accent hover:underline"
              >{{ b.name }}{{ i < c.brands.length - 1 ? ',' : '' }}</NuxtLink>
            </template>
            <span v-else>{{ t('channels.noBrand') }}</span>
          </span>
          <UiPlatformChip :platform="c.platform" />
          <UiBadge :tone="c.status === 'active' ? 'ok' : 'bad'">
            {{ t(`channels.status.${c.status}`) }}
          </UiBadge>
          <div
            v-if="owner"
            class="flex gap-2"
          >
            <!-- "Hubungkan ulang" shows as a button only when needed (account has a problem or the deadline is 14
                 days out). Otherwise it lives in the menu next to "Putuskan". -->
            <UiButton
              v-if="needsReconnect(c)"
              size="sm"
              variant="primary"
              :disabled="!ready(c.platform)"
              @click="connect(c.platform as Provider)"
            >
              {{ t('channels.reconnect') }}
            </UiButton>
            <UiDropdown
              :label="t('channels.actions', { name: c.displayName })"
              :items="[
                ...(!needsReconnect(c) && ready(c.platform) ? [{ key: 'reconnect', label: t('channels.reconnect'), icon: 'lucide:refresh-cw' }] : []),
                { key: 'disconnect', label: t('channels.disconnect'), icon: 'lucide:trash-2', danger: true },
              ]"
              align="right"
              icon-button
              @select="(key: string) => key === 'reconnect' ? connect(c.platform as Provider) : (removing = c)"
            >
              <template #trigger>
                <Icon
                  name="lucide:ellipsis"
                  class="size-4"
                  aria-hidden="true"
                />
              </template>
            </UiDropdown>
          </div>
        </li>
      </ul>
    </UiCard>

    <UiModal
      v-model:open="removeOpen"
      :title="t('channels.disconnectTitle', { name: removing?.displayName ?? '' })"
    >
      <p>{{ t('channels.disconnectBody') }}</p>
      <p
        v-if="removing?.brands.length"
        class="mt-2"
      >
        {{ t('channels.disconnectBrands', { brands: removing.brands.map(b => b.name).join(', ') }) }}
      </p>
      <template #footer>
        <UiButton @click="removing = null">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          :loading="removeBusy"
          @click="disconnect"
        >
          {{ t('channels.disconnect') }}
        </UiButton>
      </template>
    </UiModal>
  </div>
</template>
