// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { defineCommand, runMain, type ArgsDef } from 'citty'
import pkg from '../package.json' with { type: 'json' }
import { createApi, toCliError, type Api } from './api'
import { CliError, configPath, normalizeUrl, removeConfigFile, resolveConfig, writeConfigFile, type Config } from './config'
import { imageType, probeFile, uploadImage, uploadVideo, type Checks } from './media'
import { printJson, reasonText, snakeKeys, table, when } from './output'

// posmed CLI: wraps /api/v1 with no business logic of its own. Every command has --json for scripts.

const common = {
  url: { type: 'string', description: 'Posmed server URL (or POSMED_URL)' },
  key: { type: 'string', description: 'API key (or POSMED_API_KEY)' },
  json: { type: 'boolean', description: 'Print JSON for scripts' },
} as const satisfies ArgsDef

type CommonArgs = { url?: string, key?: string, json?: boolean }

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const log = (msg: string) => process.stderr.write(`${msg}\n`)
const say = (msg: string) => process.stdout.write(`${msg}\n`)

// Runs a command body with the config and API client, then prints the result or the error.
function action<A extends CommonArgs>(fn: (ctx: { args: A, api: Api, config: Config }) => Promise<unknown>, needsConfig = true) {
  // citty types args per command, here we only need the shape the command functions use.
  return async (ctx: { args: unknown }) => {
    const args = ctx.args as A
    try {
      const config = needsConfig ? await resolveConfig(args) : { url: '', key: '' }
      const out = await fn({ args, api: createApi(config), config })
      if (args.json && out !== undefined) printJson(out)
    }
    catch (err) {
      const e = toCliError(err)
      if (args.json) printJson({ error: { code: e.code, message: e.message, ...(e.data ? { data: e.data } : {}) } })
      else log(`Error: ${e.message}`)
      process.exitCode = 1
    }
  }
}

// Time from the user. Without a time zone it is read as this machine's local time, then sent with its offset.
export function parseUserTime(value: string): string {
  const v = value.trim()
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(v)) {
    if (Number.isNaN(Date.parse(v))) throw new CliError('invalid_time', `Not a valid time: ${value}`)
    return v
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/.exec(v)
  if (!m) throw new CliError('invalid_time', `Use YYYY-MM-DD HH:MM, or ISO 8601 with a time zone: ${value}`)
  const d = new Date(`${m[1]}T${m[2] ?? '00:00'}`)
  if (Number.isNaN(d.getTime())) throw new CliError('invalid_time', `Not a valid time: ${value}`)
  return d.toISOString()
}

async function confirm(question: string) {
  if (!process.stdin.isTTY) throw new CliError('confirm_required', 'Not running in a terminal, add --yes to confirm')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const answer = await rl.question(`${question} [y/N] `)
  rl.close()
  return /^y(es)?$/i.test(answer.trim())
}

function printChecks(checks: Checks) {
  say(table(Object.entries(checks).map(([p, c]) => [p, c.ok ? 'ok' : 'no', c.reasons.map(r => reasonText(r as Record<string, unknown>)).join(', ')]), ['platform', 'ok', 'reason']))
}

type TargetOut = { id: string, platform: string, channel: string | { handle: string | null, name: string } | null, scheduled_at: string, status: string, title?: string | null, post_url?: string | null, error?: string | null }
const channelName = (c: TargetOut['channel']) => (typeof c === 'string' ? c : c ? c.handle ?? c.name : '')

function printTargets(targets: TargetOut[], withTitle = false) {
  if (!targets.length) return say('Nothing scheduled.')
  say(table(targets.map(t => [
    when(t.scheduled_at),
    t.platform,
    channelName(t.channel),
    t.status,
    ...(withTitle ? [t.title ?? ''] : []),
    t.post_url ?? t.error ?? '',
    t.id,
  ]), ['when', 'platform', 'account', 'status', ...(withTitle ? ['title'] : []), 'link', 'target id']))
}

const login = defineCommand({
  meta: { name: 'login', description: 'Save the server URL and API key' },
  args: { url: common.url, key: common.key },
  run: action<CommonArgs>(async ({ args }) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr })
    const url = normalizeUrl(args.url || await rl.question('Posmed URL (for example https://posmed.example.com): '))
    const key = (args.key || await rl.question('API key (Settings › API): ')).trim()
    rl.close()
    const res = await createApi({ url, key })<{ brands: { slug: string }[] }>('/brands')
    await writeConfigFile({ url, key })
    say(`Logged in to ${url}. Brands: ${res.brands.map(b => b.slug).join(', ') || 'none yet'}.`)
    say(`Saved to ${configPath()}.`)
  }, false),
})

const logout = defineCommand({
  meta: { name: 'logout', description: 'Remove the saved API key' },
  run: action<CommonArgs>(async () => {
    await removeConfigFile()
    say('Logged out.')
  }, false),
})

const brands = defineCommand({
  meta: { name: 'brands', description: 'List brands and their accounts' },
  args: common,
  run: action<CommonArgs>(async ({ args, api }) => {
    const res = await api<{ brands: { slug: string, name: string, timezone: string, paused_at: string | null, channels: { platform: string, handle: string | null, name: string, default_time: string, status: string }[] }[] }>('/brands')
    if (args.json) return res
    for (const b of res.brands) {
      say(`${b.slug}  ${b.name}  ${b.timezone}${b.paused_at ? `  PAUSED since ${when(b.paused_at)}` : ''}`)
      for (const c of b.channels) say(`  ${c.platform.padEnd(10)} ${(c.handle ?? c.name).padEnd(24)} ${c.default_time}${c.status === 'active' ? '' : `  ${c.status}`}`)
    }
  }),
})

const validate = defineCommand({
  meta: { name: 'validate', description: 'Check a video against each platform, locally' },
  args: { file: { type: 'positional', description: 'MP4 file', required: true }, json: common.json },
  run: action<CommonArgs & { file: string }>(async ({ args }) => {
    const { info, checks } = await probeFile(args.file)
    if (!Object.values(checks).some(c => c.ok)) process.exitCode = 1
    if (args.json) return snakeKeys({ info, checks })
    const v = info.video
    say(`${args.file}: ${info.durationSec?.toFixed(1) ?? '?'} s, ${v ? `${v.width}×${v.height} ${v.codec}` : 'no video'}, ${(info.sizeBytes / 1024 ** 2).toFixed(1)} MB${info.fastStart ? '' : ', not fast-start'}`)
    printChecks(checks)
  }, false),
})

async function sha256File(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

const ingest = defineCommand({
  meta: { name: 'ingest', description: 'Upload a video (or JPEG photos) and schedule it' },
  args: {
    'files': { type: 'positional', description: 'One MP4, or 1 to 10 JPEG photos', required: true },
    'brand': { type: 'string', description: 'Brand slug', required: true },
    'date': { type: 'string', description: 'Publish date YYYY-MM-DD in the brand time zone (default today)' },
    'title': { type: 'string', description: 'YouTube title' },
    'text': { type: 'string', description: 'Caption for every platform' },
    'hashtags': { type: 'string', description: 'Hashtags, for example "#a #b"' },
    'cover': { type: 'string', description: 'Cover JPEG or PNG (YouTube and Facebook)' },
    'platforms': { type: 'string', description: 'Only these platforms, comma separated' },
    'time': { type: 'string', description: 'Time per platform, for example youtube=07:00,tiktok=19:00' },
    'meta': { type: 'string', description: 'JSON file with more ingest fields, merged into the request' },
    'idempotency-key': { type: 'string', description: 'Default: derived from the file, brand, and date' },
    'draft': { type: 'boolean', description: 'Save as draft, not scheduled' },
    'dry-run': { type: 'boolean', description: 'Check everything without saving' },
    ...common,
  },
  run: action<CommonArgs & Record<string, string | boolean | undefined> & { _: string[] }>(async ({ args, api, config }) => {
    const files = args._.length ? args._ : [String(args.files)]
    const photos = files.every(f => imageType(f) === 'image/jpeg')
    if (!photos && files.length !== 1) throw new CliError('invalid_input', 'Give one MP4, or 1 to 10 JPEG photos')
    const meta = args.meta ? JSON.parse(await readFile(String(args.meta), 'utf8')) as Record<string, unknown> : {}

    const body: Record<string, unknown> = { ...meta, brand: args.brand }
    if (args.date) body.publish_date = args.date
    if (args.title) body.title = args.title
    if (args.text) body.text = args.text
    if (args.hashtags) body.hashtags = args.hashtags
    if (args.platforms) body.platforms = String(args.platforms).split(',').map(s => s.trim()).filter(Boolean)
    if (args.time) body.schedule = Object.fromEntries(String(args.time).split(',').map(s => s.split('=').map(x => x.trim())))
    if (args.draft) body.status = 'draft'
    if (args['dry-run']) body.dry_run = true

    const hashes = await Promise.all(files.map(sha256File))
    body.idempotency_key = args['idempotency-key'] ?? `cli-${createHash('sha256').update([...hashes, args.brand, args.date ?? ''].join('|')).digest('hex').slice(0, 32)}`

    if (photos) {
      const uploaded = []
      for (const f of files) {
        if (!args.json) log(`Uploading ${f}`)
        uploaded.push(await uploadImage(api, f, 'photo'))
      }
      body.photos = uploaded.map(u => ({ upload_id: u.id }))
    }
    else {
      // Check locally first, so a file that isn't MP4 never gets uploaded.
      await probeFile(files[0]!)
      let last = -1
      const upload = await uploadVideo(api, config, files[0]!, (done, total) => {
        const pct = Math.floor((done / total) * 100)
        if (!args.json && process.stderr.isTTY && pct !== last) process.stderr.write(`\rUploading ${files[0]} ${pct}%`)
        last = pct
      })
      if (!args.json && process.stderr.isTTY) process.stderr.write('\n')
      if (upload.status !== 'ready') throw new CliError(upload.error_code ?? 'upload_invalid', `The server could not read the video (${upload.error_code})`)
      body.upload_id = upload.id
    }
    if (args.cover) body.cover_upload_id = (await uploadImage(api, String(args.cover), 'cover')).id

    const res = await api<{ content_id?: string, duplicate: boolean, dry_run?: boolean, targets: TargetOut[], skipped: { platform: string, reasons: string[] }[], clashes: { channel: string, scheduled_at: string, near: { title: string | null }[], suggestion: string }[] }>('/ingest', { method: 'POST', body })
    if (args.json) return res
    if (res.dry_run) say('Dry run, nothing saved.')
    else say(res.duplicate ? `Already ingested before: ${res.content_id}` : `Created ${res.content_id}`)
    printTargets(res.targets)
    for (const s of res.skipped) say(`Skipped ${s.platform}: ${s.reasons.join(', ')}`)
    for (const c of res.clashes) say(`Warning: ${c.channel} at ${when(c.scheduled_at)} is within 30 minutes of "${c.near[0]?.title ?? 'another post'}". Free time: ${when(c.suggestion)}`)
  }),
})

const status = defineCommand({
  meta: { name: 'status', description: 'Show the schedule, or one post with its targets' },
  args: {
    content: { type: 'positional', description: 'Content id (optional)', required: false },
    brand: { type: 'string', description: 'Brand slug' },
    days: { type: 'string', description: 'Days ahead to show (default 7, up to 62)' },
    status: { type: 'string', description: 'Only these statuses, comma separated' },
    ...common,
  },
  run: action<CommonArgs & { content?: string, brand?: string, days?: string, status?: string }>(async ({ args, api }) => {
    if (args.content) {
      const res = await api<{ content: { id: string, title: string | null, text: string | null, kind: string, brand: { name: string } | null, targets: TargetOut[] } }>(`/contents/${args.content}`)
      if (args.json) return res
      const c = res.content
      say(`${c.title ?? c.text?.slice(0, 60) ?? c.id}  (${c.kind}${c.brand ? `, ${c.brand.name}` : ''})`)
      printTargets(c.targets)
      return
    }
    const days = args.days ? Number(args.days) : 7
    if (!Number.isInteger(days) || days < 1 || days > 62) throw new CliError('invalid_input', '--days must be 1 to 62')
    const from = new Date()
    const res = await api<{ targets: TargetOut[] }>('/targets', { query: { from: from.toISOString(), to: new Date(from.getTime() + days * 86_400_000).toISOString(), brand: args.brand, status: args.status } })
    if (args.json) return res
    printTargets(res.targets, true)
  }),
})

const targetArgs = { target: { type: 'positional', description: 'Target id (from `posmed status`)', required: true }, ...common } as const satisfies ArgsDef

const reschedule = defineCommand({
  meta: { name: 'reschedule', description: 'Move one target to a new time' },
  args: { ...targetArgs, time: { type: 'positional', description: '"YYYY-MM-DD HH:MM" local time, or ISO 8601 with a zone', required: true } },
  run: action<CommonArgs & { target: string, time: string }>(async ({ args, api }) => {
    const res = await api<{ target: TargetOut, clash: { suggestion: string } | null }>(`/targets/${args.target}`, { method: 'PATCH', body: { scheduled_at: parseUserTime(args.time) } })
    if (args.json) return res
    say(`Moved to ${when(res.target.scheduled_at)}.`)
    if (res.clash) say(`Warning: another post on this account is within 30 minutes. Free time: ${when(res.clash.suggestion)}`)
  }),
})

const cancel = defineCommand({
  meta: { name: 'cancel', description: 'Cancel one target that is not published yet' },
  args: targetArgs,
  run: action<CommonArgs & { target: string }>(async ({ args, api }) => {
    const res = await api<{ target: TargetOut }>(`/targets/${args.target}/cancel`, { method: 'POST' })
    if (args.json) return res
    say(`Cancelled ${res.target.platform} ${channelName(res.target.channel)}.`)
  }),
})

const retry = defineCommand({
  meta: { name: 'retry', description: 'Send a failed or expired target again' },
  args: targetArgs,
  run: action<CommonArgs & { target: string }>(async ({ args, api }) => {
    const res = await api<{ target: TargetOut }>(`/targets/${args.target}/retry`, { method: 'POST' })
    if (args.json) return res
    say(`Retrying ${res.target.platform} ${channelName(res.target.channel)} at ${when(res.target.scheduled_at)}.`)
  }),
})

const shift = defineCommand({
  meta: { name: 'shift', description: 'Move every unsent target by whole days' },
  args: {
    'days': { type: 'string', description: 'Days, negative moves earlier', required: true },
    'brand': { type: 'string', description: 'Only this brand' },
    'from': { type: 'string', description: 'Start of the range (default now)' },
    'to': { type: 'string', description: 'End of the range (default no end)' },
    'platforms': { type: 'string', description: 'Only these platforms, comma separated' },
    'dry-run': { type: 'boolean', description: 'Only count' },
    'yes': { type: 'boolean', description: 'Do not ask for confirmation' },
    ...common,
  },
  run: action<CommonArgs & { 'days': string, 'brand'?: string, 'from'?: string, 'to'?: string, 'platforms'?: string, 'dry-run'?: boolean, 'yes'?: boolean }>(async ({ args, api }) => {
    const body = {
      days: Number(args.days),
      brand: args.brand,
      from: args.from ? parseUserTime(args.from) : undefined,
      to: args.to ? parseUserTime(args.to) : undefined,
      platforms: args.platforms ? args.platforms.split(',').map(s => s.trim()) : undefined,
    }
    const plan = await api<{ count: number }>('/targets/bulk-shift', { method: 'POST', body: { ...body, dry_run: true } })
    if (args['dry-run']) return args.json ? plan : say(`${n(plan.count, 'target')} would move ${n(body.days, 'day')}.`)
    if (!plan.count) return args.json ? plan : say('Nothing to move.')
    if (!args.yes && !await confirm(`Move ${n(plan.count, 'target')} by ${n(body.days, 'day')}?`)) return say('Nothing changed.')
    const res = await api<{ shifted: string[], skipped: { target_id: string, code: string }[] }>('/targets/bulk-shift', { method: 'POST', body })
    if (args.json) return res
    say(`Moved ${n(res.shifted.length, 'target')}.`)
    for (const s of res.skipped) say(`Skipped ${s.target_id}: ${s.code}`)
  }),
})

const brandArgs = { brand: { type: 'positional', description: 'Brand slug', required: true }, ...common } as const satisfies ArgsDef

const pause = defineCommand({
  meta: { name: 'pause', description: 'Pause a brand, its scheduled posts are held' },
  args: brandArgs,
  run: action<CommonArgs & { brand: string }>(async ({ args, api }) => {
    const res = await api<{ held: number }>(`/brands/${args.brand}/pause`, { method: 'POST' })
    if (args.json) return res
    say(`Paused ${args.brand}. ${n(res.held, 'scheduled target')} held.`)
  }),
})

const resume = defineCommand({
  meta: { name: 'resume', description: 'Resume a paused brand' },
  args: { ...brandArgs, 'dry-run': { type: 'boolean', description: 'Only show what would move' } },
  run: action<CommonArgs & { 'brand': string, 'dry-run'?: boolean }>(async ({ args, api }) => {
    if (args['dry-run']) {
      const plan = await api<{ days: number, count: number }>(`/brands/${args.brand}/resume`, { method: 'POST', body: { dry_run: true } })
      return args.json ? plan : say(plan.days ? `${n(plan.count, 'target')} would move ${n(plan.days, 'day')}.` : 'No missed targets, the schedule stays.')
    }
    const res = await api<{ days: number, shifted: string[] }>(`/brands/${args.brand}/resume`, { method: 'POST', body: {} })
    if (args.json) return res
    say(res.days ? `Resumed ${args.brand}, ${n(res.shifted.length, 'target')} moved ${n(res.days, 'day')}.` : `Resumed ${args.brand}, the schedule stays.`)
  }),
})

const remove = defineCommand({
  meta: { name: 'delete', description: 'Delete a post and its unsent schedule' },
  args: { content: { type: 'positional', description: 'Content id', required: true }, yes: { type: 'boolean', description: 'Do not ask for confirmation' }, ...common },
  run: action<CommonArgs & { content: string, yes?: boolean }>(async ({ args, api }) => {
    if (!args.yes && !await confirm(`Delete ${args.content}? Published posts stay on the platforms.`)) return say('Nothing changed.')
    const res = await api(`/contents/${args.content}`, { method: 'DELETE' })
    if (args.json) return res
    say('Deleted.')
  }),
})

const quota = defineCommand({
  meta: { name: 'quota', description: 'Plan limits and the YouTube quota for today' },
  args: common,
  run: action<CommonArgs>(async ({ args, api }) => {
    const res = await api<{ plan: string | null, limits: Record<string, number | null>, youtube: { uploads_today: number, daily_limit: number, resets_at: string } | null }>('/quota')
    if (args.json) return res
    say(`Plan: ${res.plan ?? '?'}`)
    for (const [k, v] of Object.entries(res.limits)) say(`  ${k.padEnd(22)} ${v ?? 'no limit'}`)
    if (res.youtube) say(`YouTube today: ${res.youtube.uploads_today} of ${res.youtube.daily_limit} uploads, resets ${when(res.youtube.resets_at)}`)
  }),
})

export const main = defineCommand({
  meta: { name: 'posmed', version: pkg.version, description: 'Upload and schedule short videos to YouTube, Instagram, Facebook, and TikTok through Posmed' },
  subCommands: { login, logout, brands, validate, ingest, status, reschedule, cancel, retry, shift, pause, resume, delete: remove, quota },
})

if (!process.env.VITEST) void runMain(main)
