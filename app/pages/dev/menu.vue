<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
import devId from '../../dev-i18n/id.json'
import devEn from '../../dev-i18n/en.json'

// Preview of the left sidebar menu variants, dev only. Profile and bell stay in the top right (AppNavbarActions, same
// as the app). The menu uses real data from app.config. Clicking a menu item only moves the active marker, it doesn't
// navigate.
definePageMeta({ layout: false })
const { t: tDev } = useI18n({ useScope: 'local', messages: { id: { dev: devId }, en: { dev: devEn } }, missingWarn: false, fallbackWarn: false })
const { t } = useI18n()
useHead({ title: () => tDev('dev.menuVariants.title') })
// The auth middleware skips /dev pages, so user data is loaded here to fill in the profile in the top right.
const { state: authState, refresh: refreshAuth } = useAuth()
if (!authState.value) await refreshAuth()

const mainMenu = useMenu('main')
const moreMenu = computed(() => useMenu('more').value.filter(i => !['accounts', 'brands', 'settings'].includes(i.key)))
const { data: brandData } = await useFetch<{ brands: BrandView[] }>('/api/brands')
// With no brands yet, variant D uses sample data so its shape is visible.
const brands = computed(() => brandData.value?.brands.length
  ? brandData.value.brands.map(b => ({ id: b.id, name: b.name, logoUrl: b.logoUrl, sample: false }))
  : ['Oh Kok Bisa', 'Toko Dewi', 'Gamis Dewi'].map(name => ({ id: name, name, logoUrl: null, sample: true })))

type Variant = 'fullSidebar' | 'topbarSidebar' | 'labeledRail' | 'brands' | 'collapsible' | 'topbar' | 'fullCollapsible'
const variants: Variant[] = ['fullSidebar', 'topbarSidebar', 'labeledRail', 'brands', 'collapsible', 'topbar', 'fullCollapsible']
const variant = ref<Variant>('fullSidebar')
const active = ref('/')
const collapsed = ref(false)

const itemClass = (to: string, rail = false) => [
  'flex w-full rounded-control font-medium transition-colors',
  rail ? 'flex-col items-center gap-1 px-1 py-2 text-[11px]' : 'items-center gap-3 px-3 py-2 text-sm',
  active.value === to ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg',
]
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-bg">
    <div class="flex flex-wrap items-center gap-3 border-b border-dashed border-muted/40 bg-box/40 px-4 py-2.5">
      <NuxtLink
        to="/dev/ui"
        class="text-[13px] text-muted hover:text-fg"
      >
        ← {{ tDev('dev.title') }}
      </NuxtLink>
      <h1 class="text-base">
        {{ tDev('dev.menuVariants.title') }}
      </h1>
      <div
        class="flex flex-wrap gap-1"
        role="tablist"
      >
        <button
          v-for="(v, i) in variants"
          :key="v"
          type="button"
          role="tab"
          :aria-selected="variant === v"
          class="rounded-control px-3 py-1.5 text-[13px] font-medium"
          :class="variant === v ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-surface hover:text-fg'"
          @click="variant = v"
        >
          {{ String.fromCharCode(65 + i) }}. {{ tDev(`dev.menuVariants.${v}`) }}
        </button>
      </div>
      <p class="w-full text-xs text-muted">
        {{ tDev(`dev.menuVariants.${variant}Note`) }}
      </p>
    </div>

    <!-- F: the top navbar in use today. -->
    <div
      v-if="variant === 'topbar'"
      class="min-h-0 flex-1 overflow-y-auto"
    >
      <AppNavbar
        :sticky="false"
        :active-path="active"
      />
      <DevMenuContent class="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8" />
    </div>

    <!-- G: full-height sidebar that collapses through the hamburger on the left of the top bar. Upload video sits in
         the top bar, right of the hamburger, so it stays visible even when the sidebar is collapsed. -->
    <div
      v-else-if="variant === 'fullCollapsible'"
      class="flex min-h-0 flex-1"
    >
      <aside
        class="flex h-full shrink-0 flex-col border-r border-line bg-surface pb-3 transition-[width] duration-200"
        :class="collapsed ? 'w-[72px] items-center px-2' : 'w-60 px-3'"
      >
        <!-- Logo area as tall as the top bar so the logo lines up with the bar's content, no divider. -->
        <div
          class="mb-1 flex h-14 shrink-0 items-center self-stretch"
          :class="collapsed ? '-mx-2 justify-center' : '-mx-3 px-5'"
        >
          <AppLogo
            :size="28"
            :with-name="!collapsed"
          />
        </div>
        <nav
          class="flex w-full flex-1 flex-col gap-0.5 overflow-y-auto"
          :class="collapsed && 'items-center'"
          :aria-label="t('nav.main')"
        >
          <button
            v-for="item in mainMenu"
            :key="item.key"
            type="button"
            :class="collapsed ? ['inline-flex size-10 items-center justify-center rounded-control', active === item.to ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg'] : itemClass(item.to!)"
            :title="collapsed ? t(`nav.${item.key}`) : undefined"
            @click="active = item.to!"
          >
            <Icon
              :name="item.icon"
              class="size-[18px] shrink-0"
              aria-hidden="true"
            />
            <span :class="collapsed && 'sr-only'">{{ t(`nav.${item.key}`) }}</span>
          </button>
          <p
            v-if="!collapsed"
            class="mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase"
          >
            {{ t('nav.more') }}
          </p>
          <div
            v-else
            class="my-2 h-px w-8 bg-line"
          />
          <button
            v-for="item in moreMenu"
            :key="item.key"
            type="button"
            :class="collapsed ? ['inline-flex size-10 items-center justify-center rounded-control', active === item.to ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg'] : itemClass(item.to!)"
            :title="collapsed ? t(`nav.${item.key}`) : undefined"
            @click="active = item.to!"
          >
            <Icon
              :name="item.icon"
              class="size-[18px] shrink-0"
              aria-hidden="true"
            />
            <span :class="collapsed && 'sr-only'">{{ t(`nav.${item.key}`) }}</span>
          </button>
        </nav>
        <button
          type="button"
          class="mt-2 border-t border-line pt-2"
          :class="collapsed ? ['inline-flex size-10 items-center justify-center rounded-control', active === '/settings' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg'] : itemClass('/settings')"
          :title="collapsed ? t('nav.settings') : undefined"
          @click="active = '/settings'"
        >
          <Icon
            name="lucide:settings"
            class="size-[18px] shrink-0"
            aria-hidden="true"
          />
          <span :class="collapsed && 'sr-only'">{{ t('nav.settings') }}</span>
        </button>
      </aside>
      <div class="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <header class="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
          <button
            type="button"
            class="inline-flex size-9 items-center justify-center rounded-control text-muted hover:bg-box hover:text-fg"
            :aria-label="collapsed ? tDev('dev.menuVariants.expand') : tDev('dev.menuVariants.collapse')"
            :aria-expanded="!collapsed"
            @click="collapsed = !collapsed"
          >
            <Icon
              name="lucide:menu"
              class="size-5"
              aria-hidden="true"
            />
          </button>
          <UiButton
            variant="primary"
            icon="lucide:plus"
            size="sm"
          >
            {{ t('create.title') }}
          </UiButton>
          <AppNavbarActions class="ml-auto" />
        </header>
        <DevMenuContent class="w-full max-w-[1200px] px-6 py-6" />
      </div>
    </div>

    <!-- A and C: full-height sidebar, top bar only above the content. -->
    <div
      v-else-if="variant === 'fullSidebar' || variant === 'labeledRail'"
      class="flex min-h-0 flex-1"
    >
      <aside
        class="flex h-full shrink-0 flex-col border-r border-line bg-surface py-4"
        :class="variant === 'labeledRail' ? 'w-[84px] items-center px-1.5' : 'w-60 px-3'"
      >
        <AppLogo
          :size="28"
          :with-name="variant === 'fullSidebar'"
          :class="variant === 'fullSidebar' ? 'mb-5 px-2' : 'mb-5'"
        />
        <nav
          class="flex w-full flex-1 flex-col gap-0.5 overflow-y-auto"
          :aria-label="t('nav.main')"
        >
          <button
            v-for="item in mainMenu"
            :key="item.key"
            type="button"
            :class="itemClass(item.to!, variant === 'labeledRail')"
            @click="active = item.to!"
          >
            <Icon
              :name="item.icon"
              :class="variant === 'labeledRail' ? 'size-5' : 'size-[18px]'"
              aria-hidden="true"
            />
            {{ t(`nav.${item.key}`) }}
          </button>
          <p
            v-if="variant === 'fullSidebar'"
            class="mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase"
          >
            {{ t('nav.more') }}
          </p>
          <div
            v-else
            class="mx-auto my-2 h-px w-8 bg-line"
          />
          <button
            v-for="item in moreMenu"
            :key="item.key"
            type="button"
            :class="itemClass(item.to!, variant === 'labeledRail')"
            @click="active = item.to!"
          >
            <Icon
              :name="item.icon"
              :class="variant === 'labeledRail' ? 'size-5' : 'size-[18px]'"
              aria-hidden="true"
            />
            <span :class="variant === 'labeledRail' && 'line-clamp-2 text-center leading-tight'">{{ t(`nav.${item.key}`) }}</span>
          </button>
        </nav>
        <button
          type="button"
          class="mt-2 border-t border-line pt-2"
          :class="itemClass('/settings', variant === 'labeledRail')"
          @click="active = '/settings'"
        >
          <Icon
            name="lucide:settings"
            :class="variant === 'labeledRail' ? 'size-5' : 'size-[18px]'"
            aria-hidden="true"
          />
          {{ t('nav.settings') }}
        </button>
      </aside>
      <div class="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <header class="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-6">
          <UiButton
            variant="primary"
            icon="lucide:plus"
            size="sm"
          >
            {{ t('create.title') }}
          </UiButton>
          <AppNavbarActions class="ml-auto" />
        </header>
        <DevMenuContent class="w-full max-w-[1200px] px-6 py-6" />
      </div>
    </div>

    <!-- B, D, and E: full-width top bar with logo and profile, sidebar below it. -->
    <div
      v-else
      class="flex min-h-0 flex-1 flex-col"
    >
      <header class="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <button
          v-if="variant === 'collapsible'"
          type="button"
          class="inline-flex size-9 items-center justify-center rounded-control text-muted hover:bg-box hover:text-fg"
          :aria-label="collapsed ? tDev('dev.menuVariants.expand') : tDev('dev.menuVariants.collapse')"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
        >
          <Icon
            name="lucide:menu"
            class="size-5"
            aria-hidden="true"
          />
        </button>
        <AppLogo :size="28" />
        <AppNavbarActions class="ml-auto" />
      </header>
      <div class="flex min-h-0 flex-1">
        <aside
          class="flex h-full shrink-0 flex-col border-r border-line bg-surface py-3 transition-[width] duration-200"
          :class="variant === 'collapsible' && collapsed ? 'w-[72px] items-center px-2' : 'w-60 px-3'"
        >
          <template v-if="variant === 'collapsible' && collapsed">
            <button
              type="button"
              class="mb-3 inline-flex size-10 items-center justify-center rounded-full bg-accent text-accent-fg"
              :title="t('create.title')"
              :aria-label="t('create.title')"
            >
              <Icon
                name="lucide:plus"
                class="size-5"
                aria-hidden="true"
              />
            </button>
            <button
              v-for="item in [...mainMenu, ...moreMenu]"
              :key="item.key"
              type="button"
              class="inline-flex size-10 items-center justify-center rounded-control"
              :class="active === item.to ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-box hover:text-fg'"
              :title="t(`nav.${item.key}`)"
              :aria-label="t(`nav.${item.key}`)"
              @click="active = item.to!"
            >
              <Icon
                :name="item.icon"
                class="size-[18px]"
                aria-hidden="true"
              />
            </button>
          </template>
          <template v-else>
            <UiButton
              variant="primary"
              icon="lucide:plus"
              block
              class="mb-3"
            >
              {{ t('create.title') }}
            </UiButton>
            <nav
              class="flex flex-1 flex-col gap-0.5 overflow-y-auto"
              :aria-label="t('nav.main')"
            >
              <button
                v-for="item in mainMenu"
                :key="item.key"
                type="button"
                :class="itemClass(item.to!)"
                @click="active = item.to!"
              >
                <Icon
                  :name="item.icon"
                  class="size-[18px]"
                  aria-hidden="true"
                />
                {{ t(`nav.${item.key}`) }}
              </button>

              <template v-if="variant === 'brands'">
                <p class="mt-5 mb-1 flex items-center justify-between px-3 text-[11px] font-semibold tracking-wide text-muted uppercase">
                  {{ t('nav.brands') }}
                  <Icon
                    name="lucide:plus"
                    class="size-3.5"
                    aria-hidden="true"
                  />
                </p>
                <button
                  v-for="b in brands"
                  :key="b.id"
                  type="button"
                  :class="itemClass(`/brand/${b.id}`)"
                  @click="active = `/brand/${b.id}`"
                >
                  <UiAvatar
                    :name="b.name"
                    :src="b.logoUrl ?? undefined"
                    size="sm"
                  />
                  <span class="truncate">{{ b.name }}</span>
                  <span
                    v-if="b.sample"
                    class="ml-auto text-[10px] text-muted"
                  >{{ tDev('dev.menuVariants.sample') }}</span>
                </button>
              </template>

              <p class="mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase">
                {{ t('nav.more') }}
              </p>
              <button
                v-for="item in moreMenu"
                :key="item.key"
                type="button"
                :class="itemClass(item.to!)"
                @click="active = item.to!"
              >
                <Icon
                  :name="item.icon"
                  class="size-[18px]"
                  aria-hidden="true"
                />
                {{ t(`nav.${item.key}`) }}
              </button>
            </nav>
            <button
              type="button"
              class="mt-2 border-t border-line pt-2"
              :class="itemClass('/settings')"
              @click="active = '/settings'"
            >
              <Icon
                name="lucide:settings"
                class="size-[18px]"
                aria-hidden="true"
              />
              {{ t('nav.settings') }}
            </button>
          </template>
        </aside>
        <div class="min-w-0 flex-1 overflow-y-auto">
          <DevMenuContent class="w-full max-w-[1200px] px-6 py-6" />
        </div>
      </div>
    </div>
  </div>
</template>
