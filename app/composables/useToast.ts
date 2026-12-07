// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Global toast. Rendered by UiToastHost, which is mounted once in app.vue.
export interface Toast {
  id: number
  text: string
  tone: 'info' | 'ok' | 'bad'
}

let next = 0

export function useToast() {
  const toasts = useState<Toast[]>('toasts', () => [])

  function dismiss(id: number) {
    toasts.value = toasts.value.filter(t => t.id !== id)
  }

  function show(text: string, tone: Toast['tone'] = 'info', ms = 4000) {
    const id = ++next
    toasts.value = [...toasts.value, { id, text, tone }]
    if (import.meta.client) setTimeout(() => dismiss(id), ms)
    return id
  }

  return { toasts, show, dismiss }
}
