// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Output for humans (compact tables) or machines (--json, a single JSON object on stdout).

export function printJson(value: unknown) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

export function table(rows: (string | number | null | undefined)[][], head: string[]) {
  const all = [head, ...rows.map(r => r.map(c => (c === null || c === undefined ? '' : String(c))))]
  const width = head.map((_, i) => Math.max(...all.map(r => (r[i] ?? '').length)))
  return all.map((r, n) => {
    const line = r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(width[i]!))).join('  ').trimEnd()
    return n === 0 ? line.toUpperCase() : line
  }).join('\n')
}

// Time in the machine's local zone, for example "Wed 12 Nov 07:00".
export function when(isoTime: string | null | undefined, timeZone?: string) {
  if (!isoTime) return ''
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(new Date(isoTime)).replace(',', '')
}

export const REASONS: Record<string, (r: Record<string, unknown>) => string> = {
  no_video: () => 'no video track',
  codec: r => `video codec ${r.value}, use H.264`,
  ratio: r => `${r.value} is not 9:16`,
  audio: r => `audio codec ${r.value}, use AAC`,
  duration_unknown: () => 'duration unknown',
  too_long: r => `longer than ${r.max} s`,
  too_short: r => `shorter than ${r.min} s`,
  too_large: r => `larger than ${r.maxMb ?? r.max_mb} MB`,
}

export function reasonText(r: Record<string, unknown>) {
  return REASONS[String(r.code)]?.(r) ?? String(r.code)
}

const snake = (k: string) => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)

// camelCase field names from the local parser become snake_case, same as the API.
export function snakeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeKeys)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [snake(k), snakeKeys(v)]))
}
