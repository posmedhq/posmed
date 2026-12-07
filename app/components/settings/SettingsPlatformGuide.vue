<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Guide for creating one platform's app, as compact as the old step list: small numbered text, with a link icon to
// the console and a copy icon at the end of the sentence, then "Yang sering salah" collapsed into one line.
// Content comes from app/utils/platform-guides.ts.
const props = defineProps<{ app: keyof typeof PLATFORM_GUIDES, redirectUri: string }>()
const { t, locale } = useI18n()
const toast = useToast()
const lang = computed(() => (locale.value === 'en' ? 'en' : 'id') as 'id' | 'en')
const guide = computed(() => PLATFORM_GUIDES[props.app]!)
const value = (v: string) => v.replaceAll('{REDIRECT}', props.redirectUri)

async function copy(v: string) {
  try {
    await navigator.clipboard.writeText(value(v))
    toast.show(t('help.copied'), 'ok')
  }
  catch {
    toast.show(t('errorDetail.copyFailed'), 'bad')
  }
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <ol class="flex list-decimal flex-col gap-1 pl-5 text-[13px] text-muted marker:text-muted">
      <li
        v-for="(s, i) in guide.steps"
        :key="i"
      >
        {{ s.text[lang] }}
        <a
          v-if="s.link"
          :href="s.link.href"
          target="_blank"
          rel="noopener"
          class="ml-0.5 inline-flex translate-y-0.5 text-accent hover:text-fg"
          :aria-label="s.link.label[lang]"
          :title="s.link.label[lang]"
        >
          <Icon
            name="lucide:external-link"
            class="size-3.5"
            aria-hidden="true"
          />
        </a>
        <!-- Values mentioned in the sentence are shown inline, with a copy button next to them. -->
        <span
          v-if="s.copy"
          class="ml-1 inline-flex max-w-full items-center gap-1 align-middle"
        >
          <code class="tech rounded bg-box px-1.5 py-0.5 text-[12px] break-all text-fg">{{ value(s.copy.value) }}</code>
          <button
            type="button"
            class="inline-flex shrink-0 text-accent hover:text-fg"
            :aria-label="t('platformGuide.copy', { label: s.copy.label[lang] })"
            :title="t('platformGuide.copy', { label: s.copy.label[lang] })"
            @click="copy(s.copy.value)"
          >
            <Icon
              name="lucide:copy"
              class="size-3.5"
              aria-hidden="true"
            />
          </button>
        </span>
      </li>
    </ol>
    <details class="group">
      <summary class="flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-warn [&::-webkit-details-marker]:hidden">
        <Icon
          name="lucide:chevron-right"
          class="size-3.5 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        {{ t('platformGuide.pitfalls') }}
      </summary>
      <ul class="mt-1 flex list-disc flex-col gap-1 pl-5 text-[13px] text-muted">
        <li
          v-for="(p, i) in guide.pitfalls"
          :key="i"
        >
          {{ p[lang] }}
        </li>
      </ul>
    </details>
  </div>
</template>
