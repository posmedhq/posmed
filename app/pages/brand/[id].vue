<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Brand detail: brand header, account picker on the left, and on the right the selected account's info with its
// default times in this brand.
// Below that, this brand's videos, filtered to the selected account. Summary tiles come later.
const { t, locale } = useI18n()
const route = useRoute()
const { parse } = useApiError()
const toast = useToast()
const { workspace } = useAuth()
// Deleting a brand also drops the API keys limited to it, and those are owner-only.
const isOwner = computed(() => workspace.value?.role === 'owner')
const id = computed(() => String(route.params.id))

const [{ data, refresh, error: loadError }, { data: accounts }, { data: posts, refresh: refreshPosts }] = await Promise.all([
  useFetch<{ brand: BrandView }>(() => `/api/brands/${id.value}`),
  useFetch<{ channels: ChannelView[] }>('/api/channels'),
  useFetch<{ contents: ContentView[] }>('/api/contents', { query: { brand: id } }),
])
if (loadError.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
const brand = computed(() => data.value?.brand ?? null)
useHead({ title: () => brand.value?.name ?? t('nav.brands') })

const selected = ref<string>('all')
const current = computed(() => brand.value?.channels.find(c => c.id === selected.value) ?? null)
const time = ref('')
watch(current, c => time.value = c?.defaultTime ?? '', { immediate: true })
// This brand's videos. With one account selected, only videos sent to that account, showing only that account's
// status.
const postList = computed(() => (posts.value?.contents ?? [])
  .map(c => selected.value === 'all' ? c : { ...c, targets: c.targets.filter(tg => tg.channel?.id === selected.value) })
  .filter(c => c.targets.length || selected.value === 'all'))
const savingTime = ref(false)
async function saveTime() {
  if (!brand.value || !current.value) return
  savingTime.value = true
  try {
    await $fetch(`/api/brands/${brand.value.id}/channels/${current.value.id}` as string, { method: 'PATCH', body: { defaultTime: time.value } })
    await refresh()
    toast.show(t('brands.timeSaved'), 'ok')
  }
  catch (err) {
    toast.show(parse(err).message || t('fieldErrors.invalid_time'), 'bad')
  }
  finally {
    savingTime.value = false
  }
}

const formOpen = ref(false)
const removeOpen = ref(false)
const removing = ref(false)
async function remove() {
  if (!brand.value) return
  removing.value = true
  try {
    await $fetch(`/api/brands/${brand.value.id}` as string, { method: 'DELETE' })
    toast.show(t('brands.deleted', { name: brand.value.name }), 'ok')
    await navigateTo('/brand')
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
    removing.value = false
  }
}
// Brand pause. The worker holds scheduled targets, and on resume any whose time has passed get shifted.
const held = computed(() => (posts.value?.contents ?? []).reduce((n, c) => n + c.targets.filter(tg => tg.status === 'scheduled').length, 0))
const pausedSince = computed(() => brand.value?.pausedAt ? new Date(brand.value.pausedAt).toLocaleString(locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: brand.value.timezone }) : '')
const pauseOpen = ref(false)
const resumeOpen = ref(false)
const pausing = ref(false)
const plan = ref<{ days: number, count: number } | null>(null)
async function openResume() {
  if (!brand.value) return
  plan.value = null
  resumeOpen.value = true
  try {
    plan.value = await $fetch<{ days: number, count: number }>(`/api/brands/${brand.value.id}/resume` as string, { method: 'POST', body: { dryRun: true } })
  }
  catch (err) {
    resumeOpen.value = false
    toast.show(parse(err).message, 'bad')
  }
}
async function setPaused(pause: boolean) {
  if (!brand.value) return
  pausing.value = true
  try {
    if (pause) {
      const res = await $fetch<{ held: number }>(`/api/brands/${brand.value.id}/pause` as string, { method: 'POST' })
      toast.show(t('brands.pause.paused', { n: res.held }), 'ok')
    }
    else {
      const res = await $fetch<{ days: number, shifted: number, skipped: unknown[] }>(`/api/brands/${brand.value.id}/resume` as string, { method: 'POST', body: {} })
      toast.show(res.shifted ? t('brands.pause.resumedShift', { n: res.shifted, days: res.days }) : t('brands.pause.resumed'), res.skipped.length ? 'bad' : 'ok')
      if (res.skipped.length) toast.show(t('brands.pause.skipped', { n: res.skipped.length }), 'bad')
    }
    pauseOpen.value = false
    resumeOpen.value = false
    await Promise.all([refresh(), refreshPosts()])
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    pausing.value = false
  }
}
const created = computed(() => brand.value ? new Date(brand.value.createdAt).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const layout = useContentLayout()
</script>

<template>
  <div
    v-if="brand"
    class="flex flex-col gap-5"
  >
    <nav
      class="text-[13px] text-muted"
      :aria-label="t('brands.breadcrumb')"
    >
      <NuxtLink
        to="/brand"
        class="hover:text-fg"
      >{{ t('nav.brands') }}</NuxtLink>
      <span aria-hidden="true"> › </span>
      <span class="text-fg">{{ brand.name }}</span>
    </nav>

    <div class="flex flex-wrap items-center gap-4 border-b border-line pb-5">
      <UiAvatar
        :name="brand.name"
        :src="brand.logoUrl ?? undefined"
        size="xl"
      />
      <div class="min-w-0 flex-1">
        <h1 class="truncate">
          {{ brand.name }}
        </h1>
        <p class="text-[13px] text-muted">
          <span class="tech">{{ brand.slug }}</span> · {{ brand.timezone }} · {{ t('brands.accountCount', brand.channels.length) }} · {{ t('brands.createdOn', { date: created }) }}
        </p>
      </div>
      <div class="flex gap-2">
        <UiButton
          v-if="brand.pausedAt"
          variant="primary"
          icon="lucide:play"
          @click="openResume"
        >
          {{ t('brands.pause.resume') }}
        </UiButton>
        <UiButton
          v-else
          icon="lucide:pause"
          @click="pauseOpen = true"
        >
          {{ t('brands.pause.pause') }}
        </UiButton>
        <UiButton
          icon="lucide:pencil"
          @click="formOpen = true"
        >
          {{ t('common.edit') }}
        </UiButton>
        <UiButton
          v-if="isOwner"
          variant="ghost"
          icon="lucide:trash-2"
          :title="t('common.delete')"
          :aria-label="t('common.delete')"
          @click="removeOpen = true"
        />
      </div>
    </div>

    <div
      v-if="brand.pausedAt"
      class="flex flex-wrap items-center gap-3 rounded-card border border-warn/50 bg-warn-bg px-4 py-3"
      role="status"
    >
      <Icon
        name="lucide:circle-pause"
        class="size-5 shrink-0 text-warn"
        aria-hidden="true"
      />
      <p class="min-w-0 flex-[1_1_240px] text-sm">
        <span class="font-semibold">{{ t('brands.pause.bannerTitle', { date: pausedSince }) }}</span>
        <span
          v-if="held"
          class="ml-1 text-muted"
        >{{ t('brands.pause.bannerBody', { n: held }) }}</span>
      </p>
    </div>

    <div class="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
      <!-- One card for the whole account picker, so "all accounts", the list, and the add link read as one group. -->
      <nav
        class="flex flex-col gap-0.5 self-start rounded-card border border-line bg-surface p-2 shadow-card"
        :aria-label="t('brands.accountFilter')"
      >
        <button
          type="button"
          class="flex items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm hover:bg-box"
          :class="selected === 'all' && 'bg-accent-soft font-semibold text-accent'"
          :aria-current="selected === 'all' || undefined"
          @click="selected = 'all'"
        >
          <Icon
            name="lucide:layers"
            class="size-4"
            :class="selected === 'all' ? 'text-accent' : 'text-muted'"
            aria-hidden="true"
          />
          {{ t('brands.allAccounts') }}
        </button>
        <p class="mt-2 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase">
          {{ t('brands.accounts') }}
        </p>
        <button
          v-for="c in brand.channels"
          :key="c.id"
          type="button"
          class="flex items-center gap-2.5 rounded-control px-3 py-2 text-left hover:bg-box"
          :class="selected === c.id && 'bg-accent-soft'"
          :aria-current="selected === c.id || undefined"
          @click="selected = c.id"
        >
          <UiPlatformChip
            :platform="c.platform"
            compact
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span
              class="truncate text-sm"
              :class="selected === c.id && 'font-semibold'"
            >{{ c.displayName }}</span>
            <span
              class="truncate text-xs"
              :class="c.status === 'active' ? 'text-muted' : 'text-bad'"
            >{{ c.status === 'active' ? `${c.handle ?? ''} · ${c.defaultTime}` : t(`channels.status.${c.status}`) }}</span>
          </span>
        </button>
        <button
          type="button"
          class="mt-1 border-t border-line px-3 pt-2.5 pb-1.5 text-left text-[13px] font-medium text-accent hover:underline"
          @click="formOpen = true"
        >
          {{ t('brands.addAccount') }}
        </button>
      </nav>

      <div class="flex min-w-0 flex-col gap-4">
        <UiCard v-if="current">
          <div class="flex flex-wrap items-center gap-3">
            <UiAvatar
              :name="current.displayName"
              :src="current.avatarUrl ?? undefined"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold">
                {{ current.displayName }}
              </p>
              <p class="truncate text-xs text-muted">
                {{ t(`platform.${current.platform}`) }} · {{ t(`channels.status.${current.status}`) }}
              </p>
            </div>
            <form
              class="flex flex-wrap items-end gap-2"
              @submit.prevent="saveTime"
            >
              <UiField :label="t('brands.timeInBrand')">
                <template #default="{ id: fid }">
                  <div class="w-32">
                    <UiTimeInput
                      :id="fid"
                      v-model="time"
                      class="tech"
                    />
                  </div>
                </template>
              </UiField>
              <UiButton
                type="submit"
                variant="primary"
                :loading="savingTime"
              >
                {{ t('common.save') }}
              </UiButton>
              <UiButton to="/accounts">
                {{ t('brands.manageAccount') }}
              </UiButton>
            </form>
          </div>
          <p class="mt-3 text-xs text-muted">
            {{ t('brands.timeNote', { tz: brand.timezone }) }}
          </p>
        </UiCard>

        <!-- A title row over the videos, so the list/grid toggle clearly belongs to them. -->
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-base font-semibold">
            {{ t('nav.videos') }} <span class="font-normal text-muted">· {{ postList.length }}</span>
          </h2>
          <ContentLayoutToggle v-if="postList.length" />
        </div>
        <ContentList
          v-if="postList.length && layout === 'grid'"
          :contents="postList"
          layout="grid"
          hide-brand
        />
        <UiCard
          v-else
          :padded="false"
        >
          <UiEmpty
            v-if="!postList.length"
            illustration="video"
            :title="t('brands.postsEmptyTitle')"
            :description="t('brands.postsEmptyBody')"
          >
            <UiButton
              to="/video/new"
              variant="primary"
              icon="lucide:upload"
            >
              {{ t('create.title') }}
            </UiButton>
          </UiEmpty>
          <ContentList
            v-else
            :contents="postList"
            hide-brand
          />
        </UiCard>
      </div>
    </div>

    <BrandForm
      v-model:open="formOpen"
      :brand="brand"
      :channels="accounts?.channels ?? []"
      @saved="() => refresh()"
    />

    <UiModal
      v-model:open="pauseOpen"
      :title="t('brands.pause.pauseTitle', { name: brand.name })"
    >
      <div class="flex flex-col gap-2 text-sm">
        <p>{{ t('brands.pause.pauseBody', { n: held }) }}</p>
        <p class="text-muted">
          {{ t('brands.pause.pauseNote') }}
        </p>
      </div>
      <template #footer>
        <UiButton @click="pauseOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="primary"
          icon="lucide:pause"
          :loading="pausing"
          @click="setPaused(true)"
        >
          {{ t('brands.pause.pause') }}
        </UiButton>
      </template>
    </UiModal>

    <UiModal
      v-model:open="resumeOpen"
      :title="t('brands.pause.resumeTitle', { name: brand.name })"
    >
      <p class="text-sm">
        <template v-if="!plan">
          {{ t('common.loading') }}
        </template>
        <template v-else-if="plan.days">
          {{ t('brands.pause.resumeShift', { n: plan.count, days: plan.days }) }}
        </template>
        <template v-else>
          {{ t('brands.pause.resumeNoShift') }}
        </template>
      </p>
      <template #footer>
        <UiButton @click="resumeOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="primary"
          icon="lucide:play"
          :loading="pausing"
          :disabled="!plan"
          @click="setPaused(false)"
        >
          {{ t('brands.pause.resume') }}
        </UiButton>
      </template>
    </UiModal>

    <UiModal
      v-model:open="removeOpen"
      :title="t('brands.deleteTitle', { name: brand.name })"
    >
      {{ t('brands.deleteBody') }}
      <template #footer>
        <UiButton @click="removeOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          variant="danger"
          :loading="removing"
          @click="remove"
        >
          {{ t('common.delete') }}
        </UiButton>
      </template>
    </UiModal>
  </div>
</template>
