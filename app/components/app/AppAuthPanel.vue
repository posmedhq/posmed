<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Promo panel on the left of the Masuk, Daftar, and /setup pages.
// The illustration fills the middle, the copy and bullet points close it out at the bottom.
// Top right has circles and floating platform icons, bottom right has colored boxes.
const { t } = useI18n()
const points = ['own', 'calendar', 'api', 'secure'] as const

const floatIcons: { platform: Platform, cls: string }[] = [
  { platform: 'youtube', cls: 'top-[6%] right-[20%] size-16 rotate-[-10deg]' },
  { platform: 'instagram', cls: 'top-[15%] right-[6%] size-20 rotate-[8deg]' },
  { platform: 'threads', cls: 'top-[3%] right-[4%] size-11 rotate-[14deg]' },
]
</script>

<template>
  <aside class="relative isolate h-full overflow-hidden bg-panel px-12 py-10 text-panel-fg 2xl:px-16">
    <!-- Decoration, sits behind the content and isn't clickable. -->
    <div
      class="pointer-events-none absolute inset-0 -z-10"
      aria-hidden="true"
    >
      <div class="absolute -top-40 -right-40 size-[520px] rounded-full bg-accent/25 blur-3xl" />
      <div class="absolute -top-24 -right-24 size-[380px] rounded-full border border-white/10" />
      <div class="absolute -top-8 -right-8 size-[250px] rounded-full border border-white/10" />
      <span
        v-for="f in floatIcons"
        :key="f.platform"
        class="absolute inline-flex items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-white/10 backdrop-blur-sm"
        :class="f.cls"
      >
        <Icon
          :name="PLATFORMS[f.platform].icon"
          class="size-1/2 text-white/30"
        />
      </span>
      <div class="absolute right-16 -bottom-10 size-40 rotate-12 rounded-[28px] bg-accent/30" />
      <div class="absolute right-44 bottom-2 size-20 -rotate-12 rounded-2xl bg-ok/40" />
      <div class="absolute -right-6 bottom-36 size-24 rotate-6 rounded-3xl bg-warn/35" />
    </div>

    <div class="flex h-full flex-col gap-10">
      <AppLogo />
      <div class="flex flex-1 items-center">
        <AppAuthIllustration class="max-w-[600px]" />
      </div>
      <div class="flex max-w-[740px] flex-col gap-6">
        <div class="flex flex-col gap-3">
          <h2 class="text-[36px] leading-[1.1] font-bold tracking-tight text-white xl:text-[40px]">
            {{ t('app.tagline') }}
          </h2>
          <p class="text-base leading-relaxed text-panel-muted">
            {{ t('app.description') }}
          </p>
        </div>
        <ul class="hidden grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-6 xl:grid">
          <li
            v-for="p in points"
            :key="p"
            class="flex items-start gap-3 text-[13px] leading-snug min-[1400px]:text-sm"
          >
            <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/15">
              <Icon
                name="lucide:check"
                class="size-3.5 text-accent"
                aria-hidden="true"
              />
            </span>
            {{ t(`auth.points.${p}`) }}
          </li>
        </ul>
      </div>
      <div class="flex items-center justify-between gap-4 text-xs text-panel-muted">
        <p>{{ t('app.copyright', { year: new Date().getFullYear() }) }}</p>
        <AppLegalLinks link-class="hover:text-white" />
      </div>
    </div>
  </aside>
</template>
