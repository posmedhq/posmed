<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Time input, always 24-hour (HH:MM). The browser's native type="time" follows the browser locale and can show
// AM/PM, so this uses a text input plus our own picker: the clock button opens two columns, hours 00 to 23 and minutes
// in steps of 5. Typing still works. The colon is inserted automatically, and on blur inputs like "9", "930", or "9.30"
// are normalized to "09:00", "09:30", "09:30".
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
const props = defineProps<{ invalid?: boolean, size?: 'sm' | 'md', disabled?: boolean }>()
const attrs = useAttrs()
const { t } = useI18n()

function normalize(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,4})(?:[:.](\d{1,2}))?$/)
  if (!m) return null
  let [h, min] = [m[1]!, m[2] ?? '0']
  // "930" or "0930" with no separator: the last two digits are minutes.
  if (!m[2] && m[1]!.length > 2) [h, min] = [m[1]!.slice(0, -2), m[1]!.slice(-2)]
  const hour = Number(h)
  const minute = Number(min)
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}
const text = ref(model.value)
watch(model, v => (text.value = v))
function onInput(v: string) {
  let next = v.replace(/[^\d:.]/g, '').replace('.', ':').slice(0, 5)
  if (/^\d{3,4}$/.test(next)) next = `${next.slice(0, 2)}:${next.slice(2)}`
  text.value = next
  if (/^\d{2}:\d{2}$/.test(next) && normalize(next)) model.value = next
}
function onBlur() {
  const n = normalize(text.value)
  if (n) model.value = n
  text.value = n ?? model.value
}

// The picker is teleported to body so cards with overflow-hidden don't clip it.
const wrap = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const open = ref(false)
const pos = ref({ top: 0, left: 0 })
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))
const hour = computed(() => model.value.slice(0, 2))
const minute = computed(() => model.value.slice(3, 5))
// Minutes off the 5-minute grid, like 07:13, still show so the current value is visible.
const minutes = computed(() => /^\d{2}$/.test(minute.value) && !MINUTES.includes(minute.value) ? [...MINUTES, minute.value].sort() : MINUTES)

function place() {
  const r = wrap.value?.getBoundingClientRect()
  if (!r) return
  const below = window.innerHeight - r.bottom > 230
  pos.value = { top: below ? r.bottom + 4 : r.top - 4 - 224, left: Math.min(r.left, window.innerWidth - 136) }
}
async function toggle() {
  if (props.disabled) return
  open.value = !open.value
  if (!open.value) return
  place()
  await nextTick()
  panel.value?.querySelectorAll<HTMLElement>('[aria-selected="true"]').forEach(el => el.scrollIntoView({ block: 'center' }))
}
function pick(part: 'h' | 'm', v: string) {
  const h = part === 'h' ? v : (hour.value || '00')
  const m = part === 'm' ? v : (minute.value || '00')
  model.value = `${h}:${m}`
  if (part === 'm') open.value = false
}
function outside(e: Event) {
  const target = e.target as Node
  if (!wrap.value?.contains(target) && !panel.value?.contains(target)) open.value = false
}
function onKey(e: Event) {
  if ((e as KeyboardEvent).key === 'Escape') open.value = false
}
watch(open, (on) => {
  const fn = on ? 'addEventListener' : 'removeEventListener'
  document[fn]('pointerdown', outside)
  document[fn]('keydown', onKey)
  window[fn]('scroll', place, true)
  window[fn]('resize', place)
})
onBeforeUnmount(() => (open.value = false))
</script>

<template>
  <div
    ref="wrap"
    class="relative"
    :class="attrs.class"
  >
    <UiInput
      v-bind="{ ...attrs, class: undefined }"
      :model-value="text"
      inputmode="numeric"
      autocomplete="off"
      placeholder="HH:MM"
      maxlength="5"
      :size="size"
      :invalid="invalid"
      :disabled="disabled"
      class="pr-8"
      @update:model-value="onInput"
      @blur="onBlur"
    />
    <button
      type="button"
      class="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
      :disabled="disabled"
      :aria-label="t('common.pickTime')"
      :aria-expanded="open"
      @click="toggle"
    >
      <Icon
        name="lucide:clock"
        class="size-4"
        aria-hidden="true"
      />
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        ref="panel"
        class="fixed z-50 flex h-56 w-32 overflow-hidden rounded-control border border-line bg-surface text-[13px] shadow-card"
        :style="{ top: `${pos.top}px`, left: `${pos.left}px` }"
      >
        <ul
          role="listbox"
          :aria-label="t('common.hour')"
          class="tech flex-1 overflow-y-auto border-r border-line py-1"
        >
          <li
            v-for="h in HOURS"
            :key="h"
            role="option"
            :aria-selected="h === hour"
            class="mx-1 cursor-pointer rounded px-2 py-1 text-center hover:bg-accent-soft"
            :class="h === hour && 'bg-accent text-accent-fg hover:bg-accent'"
            @click="pick('h', h)"
          >
            {{ h }}
          </li>
        </ul>
        <ul
          role="listbox"
          :aria-label="t('common.minute')"
          class="tech flex-1 overflow-y-auto py-1"
        >
          <li
            v-for="m in minutes"
            :key="m"
            role="option"
            :aria-selected="m === minute"
            class="mx-1 cursor-pointer rounded px-2 py-1 text-center hover:bg-accent-soft"
            :class="m === minute && 'bg-accent text-accent-fg hover:bg-accent'"
            @click="pick('m', m)"
          >
            {{ m }}
          </li>
        </ul>
      </div>
    </Teleport>
  </div>
</template>
