<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// 4-bar password strength meter under the password input. The common password list (same one as the server)
// is loaded separately when this is used, so other pages don't pay for it.
const props = defineProps<{ password: string, email?: string, name?: string }>()
const { t } = useI18n()

const common = shallowRef<Set<string>>()
onMounted(async () => {
  const list = await import('~~/server/data/common-passwords.json').then(m => m.default as string[]).catch(() => [])
  common.value = new Set(list)
})

const strength = computed(() => passwordStrength(props.password, { email: props.email, name: props.name, common: common.value }))
const tone = computed(() => ({ 0: 'bg-line', 1: 'bg-bad', 2: 'bg-warn', 3: 'bg-ok', 4: 'bg-ok' })[strength.value.level])
const label = computed(() => {
  const s = strength.value
  if (s.level === 0) return ''
  if (s.reason) return t(`fieldErrors.${s.reason}`)
  return t(`passwordMeter.level${s.level}`)
})
</script>

<template>
  <div
    v-if="password"
    class="flex flex-col gap-1.5"
  >
    <div
      class="grid grid-cols-4 gap-1.5"
      aria-hidden="true"
    >
      <span
        v-for="i in 4"
        :key="i"
        class="h-1.5 rounded-full transition-colors"
        :class="i <= strength.level ? tone : 'bg-line'"
      />
    </div>
    <p
      class="text-xs"
      :class="strength.level === 1 ? 'text-bad' : 'text-muted'"
      aria-live="polite"
    >
      <span class="sr-only">{{ t('passwordMeter.label') }}: </span>{{ label }}
    </p>
  </div>
</template>
