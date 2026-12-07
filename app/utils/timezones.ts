// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Time zone options: the three Indonesian zones first, then every IANA zone the runtime knows.
const INDONESIA = [
  { value: 'Asia/Jakarta', label: 'Asia/Jakarta (WIB)' },
  { value: 'Asia/Makassar', label: 'Asia/Makassar (WITA)' },
  { value: 'Asia/Jayapura', label: 'Asia/Jayapura (WIT)' },
]

export function timezoneOptions(current?: string): { value: string, label: string }[] {
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  const rest = all.filter(z => !INDONESIA.some(i => i.value === z)).map(z => ({ value: z, label: z.replace(/_/g, ' ') }))
  const options = [...INDONESIA, ...rest]
  if (current && !options.some(o => o.value === current)) options.push({ value: current, label: current })
  return options
}
