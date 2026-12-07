<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import devId from '../../dev-i18n/id.json'
import devEn from '../../dev-i18n/en.json'

// Component catalog for review. Dev only, removed from the production build in nuxt.config.
// Catalog text is loaded on this page only, so it stays out of the production translation files.
const { t } = useI18n({ useScope: 'local', messages: { id: { dev: devId }, en: { dev: devEn } }, missingWarn: false, fallbackWarn: false })
const toast = useToast()
useHead({ title: t('dev.title') })

const email = ref('kamu@contoh.id')
const password = ref('pendek')
const caption = ref('Kenapa es batu bening? #sains #fyp')
const timezone = ref('Asia/Jakarta')
const agree = ref(true)
const notify = ref(true)
const modal = ref(false)
const tab = ref('week')
const bannerVisible = ref(true)

const platforms: Platform[] = ['youtube', 'instagram', 'tiktok', 'facebook', 'threads']
const statuses = Object.keys(STATUS_TONE) as TargetStatus[]
const tokens = ['bg', 'surface', 'fg', 'muted', 'line', 'box', 'panel', 'accent', 'accent-soft', 'yt', 'ig', 'tt', 'fb', 'th', 'ok', 'warn', 'bad']
const timezones = [
  { value: 'Asia/Jakarta', label: 'Asia/Jakarta (WIB)' },
  { value: 'Asia/Makassar', label: 'Asia/Makassar (WITA)' },
  { value: 'Asia/Jayapura', label: 'Asia/Jayapura (WIT)' },
]
const menuItems = computed(() => [
  { key: 'edit', label: t('dev.sample.menuEdit'), icon: 'lucide:pencil' },
  { key: 'duplicate', label: t('dev.sample.menuDuplicate'), icon: 'lucide:copy' },
  { key: 'delete', label: t('dev.sample.menuDelete'), icon: 'lucide:trash-2', danger: true },
])
const tabs = computed(() => [
  { value: 'week', label: t('dev.sample.tabWeek'), icon: 'lucide:calendar-range' },
  { value: 'month', label: t('dev.sample.tabMonth'), icon: 'lucide:calendar' },
  { value: 'list', label: t('dev.sample.tabList'), icon: 'lucide:list' },
])
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>{{ t('dev.title') }}</h1>
        <p class="text-muted">
          {{ t('dev.intro') }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <LangSwitcher />
        <ThemeSwitcher />
      </div>
    </div>

    <UiCard :title="t('dev.tokens')">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <div
          v-for="token in tokens"
          :key="token"
          class="flex items-center gap-2"
        >
          <span
            class="size-8 shrink-0 rounded-control border border-line"
            :style="{ background: `var(--${token})` }"
          />
          <code class="tech text-xs text-muted">--{{ token }}</code>
        </div>
      </div>
    </UiCard>

    <UiCard :title="t('dev.buttons')">
      <div class="flex flex-wrap items-center gap-2">
        <UiButton variant="primary">
          {{ t('common.save') }}
        </UiButton>
        <UiButton>{{ t('common.cancel') }}</UiButton>
        <UiButton variant="ghost">
          {{ t('common.edit') }}
        </UiButton>
        <UiButton
          variant="danger"
          icon="lucide:trash-2"
        >
          {{ t('common.delete') }}
        </UiButton>
        <UiButton
          variant="primary"
          loading
        >
          {{ t('common.save') }}
        </UiButton>
        <UiButton disabled>
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="primary"
          icon="lucide:plus"
        >
          {{ t('nav.create') }}
        </UiButton>
        <UiButton size="sm">
          {{ t('common.more') }}
        </UiButton>
      </div>
    </UiCard>

    <UiCard :title="t('dev.forms')">
      <div class="grid gap-4 md:grid-cols-2">
        <UiField
          :label="t('dev.sample.email')"
          :hint="t('dev.sample.emailHint')"
        >
          <template #default="{ id, describedBy }">
            <UiInput
              :id="id"
              v-model="email"
              type="email"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('dev.sample.password')"
          :error="t('dev.sample.passwordError')"
        >
          <template #default="{ id, invalid, describedBy }">
            <UiInput
              :id="id"
              v-model="password"
              type="password"
              :invalid="invalid"
              :aria-describedby="describedBy"
            />
          </template>
        </UiField>
        <UiField
          :label="t('dev.sample.caption')"
          optional
        >
          <template #default="{ id }">
            <UiTextarea
              :id="id"
              v-model="caption"
              :rows="3"
            />
          </template>
        </UiField>
        <div class="flex flex-col gap-4">
          <UiField :label="t('dev.sample.timezone')">
            <template #default="{ id }">
              <UiSelect
                :id="id"
                v-model="timezone"
                :options="timezones"
              />
            </template>
          </UiField>
          <UiCheckbox
            v-model="agree"
            :label="t('dev.sample.agree')"
          />
          <UiSwitch
            v-model="notify"
            :label="t('dev.sample.notify')"
          />
        </div>
      </div>
    </UiCard>

    <UiCard :title="t('dev.display')">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap gap-2">
          <UiPlatformChip
            v-for="p in platforms"
            :key="p"
            :platform="p"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <UiPlatformChip
            v-for="p in platforms"
            :key="p"
            :platform="p"
            compact
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <UiStatusChip
            v-for="s in statuses"
            :key="s"
            :status="s"
          />
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <UiAvatar
            name="Akhul Syaifudin"
            size="sm"
          />
          <UiAvatar name="Akhul Syaifudin" />
          <UiAvatar
            name="ohkokbisa"
            size="lg"
          />
          <UiBadge>neutral</UiBadge>
          <UiBadge tone="accent">
            accent
          </UiBadge>
          <UiBadge tone="ok">
            ok
          </UiBadge>
          <UiBadge tone="warn">
            warn
          </UiBadge>
          <UiBadge tone="bad">
            bad
          </UiBadge>
        </div>
        <div class="grid gap-4 md:grid-cols-2">
          <UiCard :title="t('dev.sample.cardTitle')">
            <template #actions>
              <UiPlatformChip
                platform="youtube"
                compact
              />
              <UiPlatformChip
                platform="instagram"
                compact
              />
            </template>
            <p class="text-muted">
              {{ t('dev.sample.cardBody') }}
            </p>
            <p class="tech mt-2 text-xs text-muted">
              07:00 · 12:00 · 19:00 WIB
            </p>
          </UiCard>
          <div class="rounded-card border border-dashed border-line">
            <UiEmpty
              :title="t('dev.sample.emptyTitle')"
              :description="t('dev.sample.emptyBody')"
            >
              <UiButton
                variant="primary"
                icon="lucide:plus"
              >
                {{ t('dev.sample.emptyAction') }}
              </UiButton>
            </UiEmpty>
          </div>
        </div>
      </div>
    </UiCard>

    <!-- Empty state illustrations, checked in light and dark mode. -->
    <UiCard :title="t('dev.illustrations')">
      <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <figure
          v-for="name in (['video', 'accounts', 'brands', 'schedule', 'notifications', 'history'] as const)"
          :key="name"
          class="flex flex-col items-center gap-1 rounded-card border border-dashed border-line p-3"
        >
          <UiIllustration :name="name" />
          <figcaption class="tech text-xs text-muted">
            {{ name }}
          </figcaption>
        </figure>
      </div>
    </UiCard>

    <UiCard :title="t('dev.feedback')">
      <div class="flex flex-col gap-3">
        <UiBanner
          v-if="bannerVisible"
          dismissible
          @dismiss="bannerVisible = false"
        >
          {{ t('dev.sample.bannerInfo') }}
        </UiBanner>
        <UiBanner
          tone="warn"
          :title="t('dev.sample.bannerWarnTitle')"
        >
          {{ t('dev.sample.bannerWarn') }}
        </UiBanner>
        <UiBanner tone="bad">
          {{ t('dev.sample.bannerBad') }}
        </UiBanner>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton @click="toast.show(t('dev.sample.toastText'), 'ok')">
            {{ t('dev.sample.toast') }}
          </UiButton>
          <UiSpinner class="text-accent" />
          <div class="flex w-48 flex-col gap-2">
            <UiSkeleton class="h-3 w-full" />
            <UiSkeleton class="h-3 w-2/3" />
          </div>
        </div>
      </div>
    </UiCard>

    <UiCard :title="t('dev.overlay')">
      <div class="flex flex-wrap gap-3">
        <UiButton @click="modal = true">
          {{ t('dev.sample.openModal') }}
        </UiButton>
        <UiDropdown
          :label="t('dev.sample.menu')"
          :items="menuItems"
          @select="key => toast.show(key)"
        />
      </div>
      <UiModal
        v-model:open="modal"
        :title="t('dev.sample.modalTitle')"
      >
        {{ t('dev.sample.modalBody') }}
        <template #footer>
          <UiButton @click="modal = false">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton
            variant="danger"
            @click="modal = false"
          >
            {{ t('dev.sample.modalConfirm') }}
          </UiButton>
        </template>
      </UiModal>
    </UiCard>

    <UiCard :title="t('dev.navigation')">
      <UiTabs
        v-model="tab"
        :tabs="tabs"
        :label="t('dev.navigation')"
      />
      <p class="mt-3 text-muted">
        {{ t('dev.sample.tabContent', { tab: tabs.find(x => x.value === tab)?.label }) }}
      </p>
    </UiCard>

    <UiCard :title="t('dev.shell')">
      <div class="flex flex-col gap-6">
        <div class="flex flex-col gap-2">
          <p class="text-[13px] font-semibold">
            {{ t('dev.shellNavbar') }}
          </p>
          <div class="overflow-hidden rounded-card border border-line">
            <AppNavbar
              :sticky="false"
              active-path="/"
            />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <p class="text-[13px] font-semibold">
            {{ t('dev.shellBottom') }}
          </p>
          <p class="text-xs text-muted">
            {{ t('dev.shellBottomHint') }}
          </p>
          <div class="mx-auto flex h-[220px] w-full max-w-[390px] flex-col justify-end overflow-hidden rounded-[28px] border-8 border-fg/80 bg-bg">
            <div class="flex-1 p-4 text-[13px] text-muted">
              {{ t('dev.shellPhone') }}
            </div>
            <AppBottomBar
              :fixed="false"
              active-path="/"
            />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <p class="text-[13px] font-semibold">
            {{ t('dev.shellFooter') }}
          </p>
          <div class="rounded-card border border-line [&>footer]:rounded-card">
            <AppFooter />
          </div>
        </div>
      </div>
    </UiCard>

    <UiCard :title="t('dev.layouts')">
      <div class="flex flex-wrap gap-2">
        <UiButton
          to="/dev/auth"
          icon="lucide:log-in"
        >
          {{ t('dev.sample.openAuth') }}
        </UiButton>
        <UiButton
          to="/"
          icon="lucide:layout-dashboard"
        >
          {{ t('dev.sample.openApp') }}
        </UiButton>
      </div>
    </UiCard>
  </div>
</template>
