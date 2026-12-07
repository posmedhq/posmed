// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// For modals and bottom sheets: focus stays in the panel, Esc closes, focus goes back to the trigger, and page scroll
// is locked.
import type { Ref } from 'vue'

const FOCUSABLE = 'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'

export function useFocusTrap(panel: Ref<HTMLElement | undefined>, open: Ref<boolean>) {
  let opener: Element | null = null

  const focusables = () => [...(panel.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    .filter(el => !el.hasAttribute('disabled'))

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      open.value = false
      return
    }
    if (e.key !== 'Tab') return
    const items = focusables()
    if (!items.length) return
    const first = items[0]!
    const last = items[items.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    }
    else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  watch(open, async (value) => {
    if (!import.meta.client) return
    if (value) {
      opener = document.activeElement
      document.body.style.overflow = 'hidden'
      await nextTick()
      focusables()[0]?.focus()
    }
    else {
      document.body.style.overflow = ''
      ;(opener as HTMLElement | null)?.focus?.()
    }
  })

  onBeforeUnmount(() => {
    if (import.meta.client) document.body.style.overflow = ''
  })

  return { onKeydown }
}
