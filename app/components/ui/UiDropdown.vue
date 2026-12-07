<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Simple menu: up and down arrows move between items, Esc closes and returns focus to the trigger.
// placement="up" opens upward, for menus in the footer or near the bottom of the screen.
// Items with `checked` act as a single choice, like language and theme.
// `heading` shows a section title above items, `separator` a divider, for menus with several groups.
export interface DropdownItem {
  key: string
  label: string
  icon?: string
  danger?: boolean
  checked?: boolean
  heading?: string
  separator?: boolean
  // Small text on the right, e.g. the workspace role.
  hint?: string
}

const props = withDefaults(defineProps<{
  label: string
  items: DropdownItem[]
  align?: 'left' | 'right'
  placement?: 'down' | 'up'
  size?: 'sm' | 'md'
  // Trigger without border or chevron, e.g. the avatar in the navbar.
  bare?: boolean
  // Symmetric round icon trigger without border, e.g. the ⋯ button at the end of a row.
  iconButton?: boolean
  // Small borderless trigger with a chevron, e.g. the language picker next to the theme toggle.
  plain?: boolean
  // Menu placed against the screen instead of the trigger, for triggers inside a scrolling box (a table that scrolls
  // sideways on phones) that would otherwise cut the menu off. It opens upward when there's no room below.
  floating?: boolean
}>(), { align: 'left', placement: 'down', size: 'md' })
const emit = defineEmits<{ select: [key: string] }>()

const open = ref(false)
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const menuId = useId()

// The alignment side can flip if the requested side would overflow the screen, e.g. on mobile.
const side = ref(props.align)

const itemEls = () => [...(root.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]

const floatStyle = ref<Record<string, string>>({})
function placeFloating() {
  const t = trigger.value?.getBoundingClientRect()
  const m = menu.value?.getBoundingClientRect()
  if (!t || !m) return
  const below = window.innerHeight - t.bottom
  const top = below < m.height + 12 && t.top > m.height + 12 ? t.top - m.height - 4 : t.bottom + 4
  const left = props.align === 'right' ? Math.max(8, t.right - m.width) : Math.min(t.left, window.innerWidth - m.width - 8)
  floatStyle.value = { position: 'fixed', top: `${Math.round(top)}px`, left: `${Math.round(left)}px` }
}

function fitToViewport() {
  if (props.floating) return placeFloating()
  side.value = props.align
  const rect = menu.value?.getBoundingClientRect()
  if (!rect) return
  if (rect.left < 8) side.value = 'left'
  else if (rect.right > window.innerWidth - 8) side.value = 'right'
}

async function show() {
  open.value = true
  await nextTick()
  fitToViewport()
  const items = itemEls()
  const checked = props.items.findIndex(i => i.checked)
  ;(items[checked >= 0 ? checked : 0] ?? items[0])?.focus({ preventScroll: true })
}

function close(returnFocus = true) {
  open.value = false
  if (returnFocus) trigger.value?.focus()
}

function onMenuKey(e: KeyboardEvent) {
  const items = itemEls()
  const i = items.indexOf(document.activeElement as HTMLElement)
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    items[(i + 1) % items.length]?.focus()
  }
  else if (e.key === 'ArrowUp') {
    e.preventDefault()
    items[(i - 1 + items.length) % items.length]?.focus()
  }
  else if (e.key === 'Escape') {
    // Only closes this menu, not the modal or panel wrapping it.
    e.stopPropagation()
    close()
  }
  else if (e.key === 'Tab') {
    close(false)
  }
}

function choose(key: string) {
  emit('select', key)
  close()
}

function onOutside(e: MouseEvent) {
  if (open.value && !root.value?.contains(e.target as Node)) close(false)
}

// A floating menu doesn't follow the page, so scrolling or resizing closes it.
function onMove() {
  if (open.value && props.floating) close(false)
}
onMounted(() => {
  document.addEventListener('click', onOutside)
  window.addEventListener('scroll', onMove, true)
  window.addEventListener('resize', onMove)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onOutside)
  window.removeEventListener('scroll', onMove, true)
  window.removeEventListener('resize', onMove)
})
</script>

<template>
  <div
    ref="root"
    class="relative inline-block"
  >
    <button
      ref="trigger"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-label="$slots.trigger ? label : undefined"
      class="inline-flex items-center gap-1.5 font-medium"
      :class="iconButton ? 'size-8 justify-center rounded-full text-muted hover:bg-box hover:text-fg' : plain ? 'h-8 rounded-control px-2 text-[13px] text-muted hover:bg-box hover:text-fg' : bare ? 'gap-2 rounded-full py-0.5 pr-1 pl-0.5 hover:bg-box lg:pr-2.5' : ['rounded-control border border-line hover:border-muted', size === 'sm' ? 'h-8 bg-bg px-2.5 text-[13px]' : 'h-10 bg-surface px-3 text-sm']"
      @click="open ? close() : show()"
      @keydown.down.prevent="show"
      @keydown.up.prevent="show"
    >
      <slot name="trigger">
        {{ label }}
      </slot>
      <Icon
        v-if="!bare && !iconButton"
        :name="placement === 'up' ? 'lucide:chevron-up' : 'lucide:chevron-down'"
        class="size-3.5 text-muted"
        aria-hidden="true"
      />
    </button>
    <div
      v-show="open"
      :id="menuId"
      ref="menu"
      role="menu"
      :aria-label="label"
      class="z-30 max-w-72 min-w-44 rounded-xl border border-line bg-surface p-1 shadow-card"
      :class="floating ? 'fixed' : ['absolute', side === 'right' ? 'right-0' : 'left-0', placement === 'up' ? 'bottom-full mb-1' : 'top-full mt-1']"
      :style="floating ? floatStyle : undefined"
      @keydown="onMenuKey"
    >
      <slot name="header" />
      <template
        v-for="item in items"
        :key="item.key"
      >
        <div
          v-if="item.separator"
          class="-mx-1 my-1 border-t border-line"
          role="separator"
        />
        <p
          v-if="item.heading"
          class="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase"
          aria-hidden="true"
        >
          {{ item.heading }}
        </p>
        <button
          type="button"
          :role="item.checked !== undefined ? 'menuitemradio' : 'menuitem'"
          :aria-checked="item.checked !== undefined ? item.checked : undefined"
          tabindex="-1"
          class="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-[13px] hover:bg-box focus-visible:bg-box focus-visible:outline-none"
          :class="[item.danger ? 'text-bad' : 'text-fg', item.checked && 'font-semibold']"
          @click="choose(item.key)"
        >
          <Icon
            v-if="item.icon"
            :name="item.icon"
            class="size-4"
            :class="item.checked ? 'text-accent' : 'text-muted'"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
          <span
            v-if="item.hint"
            class="shrink-0 text-[11px] font-normal text-muted"
          >{{ item.hint }}</span>
          <Icon
            v-if="item.checked"
            name="lucide:check"
            class="size-4 text-accent"
            aria-hidden="true"
          />
        </button>
      </template>
    </div>
  </div>
</template>
