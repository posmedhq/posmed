<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Caption with inline hashtags. Typing # suggests hashtags the brand has used before, picked with click, Enter,
// or Tab, with up and down arrows to move. Hashtags already in the caption aren't suggested again.
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
const props = withDefaults(defineProps<{ suggestions?: string[], invalid?: boolean, rows?: number }>(), { suggestions: () => [], rows: 4 })
const attrs = useAttrs()
const { t } = useI18n()
const uid = useId()

const el = ref<HTMLTextAreaElement | null>(null)
// The hashtag word being typed (without #) and the position of the #. null means no hashtag is being typed.
const query = ref<string | null>(null)
const start = ref(0)
const active = ref(0)
const TAG = /#[\p{L}\p{N}_]+/gu

function track() {
  const area = el.value
  if (!area || area.selectionStart !== area.selectionEnd) {
    query.value = null
    return
  }
  const before = area.value.slice(0, area.selectionStart)
  const m = before.match(/(^|\s)#([\p{L}\p{N}_]*)$/u)
  if (!m) {
    query.value = null
    return
  }
  if (query.value !== m[2]) active.value = 0
  query.value = m[2]!
  start.value = before.length - m[2]!.length - 1
}

const matches = computed(() => {
  if (query.value === null) return []
  const q = query.value.toLowerCase()
  // Other hashtags already in the caption, excluding the one being typed.
  const text = model.value.slice(0, start.value) + model.value.slice(start.value + q.length + 1)
  const present = new Set((text.match(TAG) ?? []).map(s => s.toLowerCase()))
  return props.suggestions
    .filter(s => s.slice(1).toLowerCase().startsWith(q) && s.slice(1).toLowerCase() !== q && !present.has(s.toLowerCase()))
    .slice(0, 6)
})
const open = computed(() => matches.value.length > 0)

async function pick(tag: string) {
  const area = el.value
  if (!area) return
  const end = area.selectionStart
  const after = model.value.slice(end).replace(/^[\p{L}\p{N}_]*/u, '')
  const insert = after.startsWith(' ') || after.startsWith('\n') ? tag : `${tag} `
  model.value = model.value.slice(0, start.value) + insert + after
  query.value = null
  await nextTick()
  const caret = start.value + insert.length
  area.setSelectionRange(caret, caret)
  area.focus()
}

function onKey(e: KeyboardEvent) {
  if (!open.value) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const n = matches.value.length
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
  }
  else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault()
    pick(matches.value[active.value]!)
  }
  else if (e.key === 'Escape') {
    e.preventDefault()
    query.value = null
  }
}
</script>

<template>
  <div class="relative">
    <textarea
      v-bind="attrs"
      ref="el"
      v-model="model"
      :rows="rows"
      :class="[controlClass(invalid), 'py-2 leading-relaxed']"
      :aria-invalid="invalid || undefined"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open"
      :aria-controls="`${uid}-list`"
      :aria-activedescendant="open ? `${uid}-${active}` : undefined"
      @input="track"
      @click="track"
      @keyup="(e: KeyboardEvent) => ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && track()"
      @keydown="onKey"
      @blur="query = null"
    />
    <ul
      v-show="open"
      :id="`${uid}-list`"
      role="listbox"
      :aria-label="t('create.hashtagSuggestions')"
      class="absolute top-full left-0 z-20 mt-1 min-w-48 overflow-hidden rounded-control border border-line bg-surface py-1 text-sm shadow-card"
    >
      <li
        v-for="(tag, i) in matches"
        :id="`${uid}-${i}`"
        :key="tag"
        role="option"
        :aria-selected="i === active"
        class="cursor-pointer px-3 py-1.5"
        :class="i === active ? 'bg-accent-soft text-accent' : 'hover:bg-box'"
        @mousedown.prevent="pick(tag)"
        @mouseenter="active = i"
      >
        {{ tag }}
      </li>
    </ul>
  </div>
</template>
