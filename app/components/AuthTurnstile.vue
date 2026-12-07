<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Cloudflare Turnstile in invisible mode. The widget runs when the form is submitted, not on page load,
// and only shows up if Cloudflare needs interaction (appearance interaction-only).
// The Invisible type is picked when creating the site key in the Cloudflare dashboard.
interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  execute: (id: string) => void
  reset: (id: string) => void
  remove: (id: string) => void
}

const props = defineProps<{ siteKey: string }>()
const { locale } = useI18n()
const el = ref<HTMLElement>()
let widgetId: string | undefined
let pending: { resolve: (token: string) => void, reject: (err: Error) => void } | undefined

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading: Promise<TurnstileApi> | undefined
function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi }
  if (w.turnstile) return Promise.resolve(w.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.onload = () => w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile'))
    script.onerror = () => reject(new Error('turnstile'))
    document.head.appendChild(script)
  })
  return loading
}

onMounted(async () => {
  const api = await loadTurnstile().catch(() => undefined)
  if (!api || !el.value) return
  widgetId = api.render(el.value, {
    'sitekey': props.siteKey,
    'execution': 'execute',
    'appearance': 'interaction-only',
    'language': locale.value,
    'callback': (token: string) => pending?.resolve(token),
    'error-callback': () => pending?.reject(new Error('turnstile')),
    'expired-callback': () => pending?.reject(new Error('turnstile')),
  })
})

onBeforeUnmount(() => {
  const w = window as unknown as { turnstile?: TurnstileApi }
  if (widgetId) w.turnstile?.remove(widgetId)
})

// Tokens are single use, so every submit requests a fresh one.
async function getToken(): Promise<string> {
  const api = await loadTurnstile()
  if (!widgetId) throw new Error('turnstile')
  return new Promise((resolve, reject) => {
    pending = { resolve, reject }
    api.reset(widgetId!)
    api.execute(widgetId!)
  })
}

defineExpose({ getToken })
</script>

<template>
  <div ref="el" />
</template>
