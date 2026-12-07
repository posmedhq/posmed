// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Turns a $fetch error into translated text, plus per-field errors when there are any.
export function useApiError() {
  const { t, te } = useI18n()

  function parse(err: unknown): { message: string, fields: Record<string, string>, code?: string } {
    const e = err as { data?: { data?: { code?: string, retryAfter?: number, fields?: Record<string, string> } }, response?: unknown }
    const data = e?.data?.data
    const fields = Object.fromEntries(Object.entries(data?.fields ?? {}).map(([k, code]) => [k, t(`fieldErrors.${code}`)]))
    if (!e?.response) return { message: t('apiErrors.network'), fields }
    const code = data?.code
    if (code === 'invalid_input') return { message: '', fields, code }
    if (code === 'rate_limited') return { message: t('apiErrors.rate_limited', { minutes: Math.max(1, Math.ceil((data?.retryAfter ?? 60) / 60)) }), fields }
    const key = `apiErrors.${code}`
    return { message: code && te(key) ? t(key) : t('apiErrors.unknown'), fields, code }
  }

  return { parse }
}
