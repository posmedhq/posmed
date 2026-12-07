<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Help and API docs: table of contents on the left, content on the right. Content comes from
// app/utils/api-docs.ts and only covers endpoints that already exist. curl samples use the address of the server
// currently open.
const { t, locale } = useI18n()
useHead({ title: t('nav.help') })
const toast = useToast()
const origin = useRequestURL().origin
const lang = computed(() => (locale.value === 'en' ? 'en' : 'id') as 'id' | 'en')
const code = (c: string) => c.replaceAll('{ORIGIN}', origin)

const GROUPS = ['guide', 'endpoint', 'more'] as const
// Remember the sample language in localStorage. Falls back to curl when browser storage isn't available.
type SampleLang = 'curl' | 'php' | 'node' | 'python'
const sampleLang = ref<SampleLang>('curl')
onMounted(() => {
  try {
    const saved = localStorage.getItem('posmed-doc-lang')
    if (saved && ['curl', 'php', 'node', 'python'].includes(saved)) sampleLang.value = saved as SampleLang
  }
  catch {
    // No browser storage (private mode), stay on curl.
  }
})
watch(sampleLang, (v) => {
  try {
    localStorage.setItem('posmed-doc-lang', v)
  }
  catch {
    // Can't be saved, so the choice only lasts while on this page.
  }
})
const sampleOf = (list: { lang: SampleLang, code: string }[]) => (list.find(x => x.lang === sampleLang.value) ?? list[0]!).code
// Free-form tabs per block, first tab by default.
const tabs = reactive<Record<string, string>>({})
const tabOf = (id: string, i: number, list: { label: string }[]) => tabs[`${id}-${i}`] ?? list[0]!.label
const tabCode = (id: string, i: number, list: { label: string, code: string }[]) => (list.find(x => x.label === tabOf(id, i, list)) ?? list[0]!).code
// Section currently being read, based on scroll position. Used to highlight the table of contents.
const current = ref(API_DOCS[0]!.id)
let observer: IntersectionObserver | undefined
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    const top = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
    if (top) current.value = top.target.id
  }, { rootMargin: '-80px 0px -60% 0px' })
  for (const s of API_DOCS) {
    const el = document.getElementById(s.id)
    if (el) observer.observe(el)
  }
})
onBeforeUnmount(() => observer?.disconnect())

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.show(t('help.copied'), 'ok')
  }
  catch {
    toast.show(t('errorDetail.copyFailed'), 'bad')
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-baseline gap-3">
      <h1>{{ t('nav.help') }}</h1>
      <span class="text-xs text-muted">{{ t('help.subtitle') }}</span>
    </div>

    <div class="flex flex-wrap items-start gap-5">
      <!-- Table of contents styled like the Pengaturan menu: grouped, endpoints with method badges, and the section
           being read highlighted. Stays visible while scrolling on wide screens. -->
      <nav
        class="flex w-full flex-col gap-0.5 lg:sticky lg:top-[72px] lg:w-60 lg:shrink-0"
        :aria-label="t('help.toc')"
      >
        <template
          v-for="g in GROUPS"
          :key="g"
        >
          <p
            class="px-3 pb-1 text-[11px] font-semibold tracking-[.06em] text-muted uppercase"
            :class="g !== 'guide' && 'pt-4'"
          >
            {{ t(`help.groups.${g}`) }}
          </p>
          <a
            v-for="s in API_DOCS.filter(x => x.group === g)"
            :key="s.id"
            :href="`#${s.id}`"
            class="flex min-w-0 items-center gap-2.5 rounded-[10px] border px-3 py-2 text-sm font-medium transition-colors"
            :class="current === s.id
              ? 'border-line bg-surface font-semibold text-accent shadow-[var(--shadow),inset_3px_0_0_var(--accent)]'
              : 'border-transparent text-muted hover:border-line hover:bg-surface hover:text-fg'"
            :aria-current="current === s.id ? 'location' : undefined"
          >
            <span
              v-if="s.method"
              class="tech w-10 shrink-0 rounded-[5px] py-0.5 text-center text-[10.5px] font-bold"
              :class="s.method === 'GET' ? 'bg-ok-bg text-ok' : 'bg-accent-soft text-accent'"
            >{{ s.method }}</span>
            <Icon
              v-else-if="s.icon"
              :name="s.icon"
              class="size-[18px] shrink-0"
              aria-hidden="true"
            />
            <span
              class="truncate"
              :class="s.path && 'tech text-[13px]'"
            >{{ s.path ? s.path.replace('/api/v1', '') : s.title[lang] }}</span>
          </a>
        </template>
        <NuxtLink
          to="/settings/api"
          class="mt-4 flex items-center gap-2.5 rounded-[10px] border border-dashed border-line px-3 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
        >
          <Icon
            name="lucide:key-round"
            class="size-[18px]"
            aria-hidden="true"
          />
          {{ t('help.manageKeys') }}
        </NuxtLink>
        <a
          href="/docs"
          class="mt-2 flex items-center gap-2.5 rounded-[10px] border border-dashed border-line px-3 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
        >
          <Icon
            name="lucide:book-open"
            class="size-[18px]"
            aria-hidden="true"
          />
          {{ t('help.fullReference') }}
        </a>
      </nav>

      <div class="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        <section
          v-for="s in API_DOCS"
          :id="s.id"
          :key="s.id"
          class="flex scroll-mt-20 flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card"
        >
          <h2 class="tech text-base font-bold">
            {{ s.title[lang] }}
          </h2>
          <template
            v-for="(b, i) in s.blocks"
            :key="i"
          >
            <p
              v-if="b.p"
              class="text-sm leading-relaxed"
            >
              {{ code(b.p[lang]) }}
            </p>
            <ul
              v-if="b.list"
              class="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed"
            >
              <li
                v-for="(item, j) in b.list"
                :key="j"
              >
                {{ item[lang] }}
              </li>
            </ul>
            <!-- Samples per language. The language choice is remembered in this browser. -->
            <div
              v-if="b.samples"
              class="flex flex-col gap-2"
            >
              <UiTabs
                :model-value="b.samples.some(x => x.lang === sampleLang) ? sampleLang : b.samples[0]!.lang"
                :tabs="b.samples.map(x => ({ value: x.lang, label: t(`help.langs.${x.lang}`) }))"
                :label="t('help.language')"
                @update:model-value="sampleLang = $event as SampleLang"
              />
              <div class="relative">
                <pre class="tech max-h-[480px] overflow-auto rounded-control bg-ink p-4 pr-12 text-[12.5px] leading-relaxed text-white">{{ code(sampleOf(b.samples)) }}</pre>
                <button
                  type="button"
                  class="absolute top-2 right-2 flex size-8 items-center justify-center rounded-control text-white/70 hover:bg-white/10 hover:text-white"
                  :aria-label="t('help.copyCode')"
                  :title="t('help.copyCode')"
                  @click="copy(code(sampleOf(b.samples)))"
                >
                  <Icon
                    name="lucide:copy"
                    class="size-4"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
            <!-- Samples with free-form tabs, for example one per MCP client app. -->
            <div
              v-if="b.tabs"
              class="flex flex-col gap-2"
            >
              <UiTabs
                :model-value="tabOf(s.id, i, b.tabs)"
                :tabs="b.tabs.map(x => ({ value: x.label, label: x.label }))"
                :label="s.title[lang]"
                @update:model-value="tabs[`${s.id}-${i}`] = $event"
              />
              <div class="relative">
                <pre class="tech max-h-[480px] overflow-auto rounded-control bg-ink p-4 pr-12 text-[12.5px] leading-relaxed text-white">{{ code(tabCode(s.id, i, b.tabs)) }}</pre>
                <button
                  type="button"
                  class="absolute top-2 right-2 flex size-8 items-center justify-center rounded-control text-white/70 hover:bg-white/10 hover:text-white"
                  :aria-label="t('help.copyCode')"
                  :title="t('help.copyCode')"
                  @click="copy(code(tabCode(s.id, i, b.tabs)))"
                >
                  <Icon
                    name="lucide:copy"
                    class="size-4"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
            <div
              v-if="b.code"
              class="relative"
            >
              <pre class="relative tech overflow-x-auto rounded-control bg-ink p-4 pr-12 text-[12.5px] leading-relaxed text-white">{{ code(b.code) }}</pre>
              <button
                type="button"
                class="absolute top-2 right-2 flex size-8 items-center justify-center rounded-control text-white/70 hover:bg-white/10 hover:text-white"
                :aria-label="t('help.copyCode')"
                :title="t('help.copyCode')"
                @click="copy(code(b.code))"
              >
                <Icon
                  name="lucide:copy"
                  class="size-4"
                  aria-hidden="true"
                />
              </button>
            </div>
            <div
              v-if="b.fields"
              class="relative overflow-x-auto"
            >
              <table class="w-full min-w-[520px] text-sm">
                <thead>
                  <tr class="border-b border-line text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
                    <th class="py-2 pr-4">
                      {{ t('help.field') }}
                    </th>
                    <th class="py-2">
                      {{ t('help.description') }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="f in b.fields"
                    :key="f.name"
                    class="border-b border-line/60 align-top last:border-0"
                  >
                    <td class="py-2 pr-4 whitespace-nowrap">
                      <code class="tech font-semibold">{{ f.name }}</code>
                      <span
                        v-if="f.required"
                        class="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent"
                      >{{ t('help.required') }}</span>
                    </td>
                    <td class="py-2 leading-relaxed text-muted">
                      {{ f.desc[lang] }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </section>
      </div>
    </div>
  </div>
</template>
