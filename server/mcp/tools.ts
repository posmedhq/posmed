// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Stage 1 MCP tools. Each tool calls the same /api/v1 route as the REST API and CLI through Nitro's internal fetch
// (no network), so validation, API key brand limits and data shapes match exactly. Descriptions are in English
// because models and agents read them.

type Schema = Record<string, unknown>
export type Call = (path: string, opts?: { method?: string, body?: unknown, query?: Record<string, unknown> }) => Promise<unknown>

export interface Tool {
  name: string
  title: string
  description: string
  inputSchema: Schema
  annotations: { readOnlyHint?: boolean, destructiveHint?: boolean, idempotentHint?: boolean, openWorldHint?: boolean }
  run: (args: Record<string, unknown>, call: Call) => Promise<unknown>
}

const str = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra })
const PLATFORMS = ['youtube', 'instagram', 'facebook', 'tiktok', 'threads']
const time = (description: string) => str(`${description} ISO 8601 with a time zone, for example 2026-11-12T07:00:00+07:00.`)
const object = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: 'object', properties, required, additionalProperties: false })
const id = (value: unknown) => encodeURIComponent(String(value ?? ''))

export class ToolInputError extends Error {}

function need(args: Record<string, unknown>, ...names: string[]) {
  const missing = names.filter(n => args[n] === undefined || args[n] === null || args[n] === '')
  if (missing.length) throw new ToolInputError(`Missing ${missing.join(', ')}`)
}

export const TOOLS: Tool[] = [
  {
    name: 'list_brands',
    title: 'List brands',
    description: 'Brands this API key can post to, with their social accounts, default posting times, time zone, and whether the brand is paused. Call this first to find the brand slug.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
    run: (_, call) => call('/brands'),
  },
  {
    name: 'list_accounts',
    title: 'List accounts',
    description: 'Connected social accounts (YouTube, Instagram, Facebook, TikTok) with their status and the brands that use them. An account with status reauth_required must be reconnected by the user in the Posmed dashboard before it can post.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
    run: (_, call) => call('/accounts'),
  },
  {
    name: 'get_upload_url',
    title: 'Get an upload URL',
    description: [
      'Starts a video upload and returns where to send the MP4 file (up to 5 GB, vertical 9:16 works best).',
      'mode single: PUT the whole file to url with the given headers.',
      'mode multipart: PUT each part_size slice to parts[].url and keep each ETag response header.',
      'mode local: PUT the whole file to url with the given headers plus the same Authorization: Bearer API key.',
      'Then call complete_upload. The upload id is used as upload_id in create_post. URLs are valid for 2 hours.',
    ].join(' '),
    inputSchema: object({ filename: str('File name, for example es-batu-bening.mp4.'), size: { type: 'integer', minimum: 1, description: 'File size in bytes.' } }, ['size']),
    annotations: { readOnlyHint: false, idempotentHint: false },
    run: (args, call) => {
      need(args, 'size')
      return call('/uploads', { method: 'POST', body: { filename: args.filename, size: args.size, content_type: 'video/mp4' } })
    },
  },
  {
    name: 'complete_upload',
    title: 'Complete an upload',
    description: 'Finishes a video upload after the file was sent. Reads the MP4 header and returns status ready or invalid, plus checks per platform showing which platforms accept the video and why not.',
    inputSchema: object({
      upload_id: str('Upload id from get_upload_url.'),
      parts: { type: 'array', description: 'Multipart mode only: every part in order.', items: object({ part_number: { type: 'integer' }, etag: str('ETag response header of that part.') }, ['part_number', 'etag']) },
    }, ['upload_id']),
    annotations: { readOnlyHint: false, idempotentHint: true },
    run: (args, call) => {
      need(args, 'upload_id')
      return call(`/uploads/${id(args.upload_id)}/complete`, { method: 'POST', body: { parts: args.parts ?? [] } })
    },
  },
  {
    name: 'create_post',
    title: 'Create a post',
    description: [
      'Schedules an uploaded video (upload_id) or uploaded photos to every account in a brand. Each account posts at its default time on publish_date unless schedule or accounts say otherwise.',
      'title is required when the brand has a YouTube account. text is the caption for every platform.',
      'Use dry_run true first to see the targets that would be created, then ask the user to confirm before creating real posts.',
      'Sending the same idempotency_key again returns the existing post instead of a duplicate.',
      'The reply lists targets (one per account), skipped accounts with reasons, and clashes, warnings about other posts on the same account within 30 minutes.',
    ].join(' '),
    inputSchema: object({
      brand: str('Brand slug from list_brands.'),
      upload_id: str('Video upload id. Required unless photos is given.'),
      photos: { type: 'array', description: '1 to 10 photo upload ids for an Instagram or Facebook photo post, uploaded through the REST API /api/v1/uploads/photo.', items: object({ upload_id: str('Photo upload id.') }, ['upload_id']) },
      publish_date: str('Date in the brand time zone, YYYY-MM-DD. Default today.'),
      title: str('YouTube title.'),
      text: str('Caption used by every platform without its own.'),
      hashtags: str('For example "#a #b".'),
      platforms: { type: 'array', items: { type: 'string', enum: PLATFORMS }, description: 'Only post to these platforms.' },
      schedule: { type: 'object', additionalProperties: { type: 'string' }, description: 'Time per platform, HH:MM in the brand time zone, for example {"youtube":"07:00"}.' },
      accounts: { type: 'object', description: 'Overrides per account keyed by handle or account id: enabled, time (HH:MM), title, caption, format ("story", Instagram only).' },
      status: { type: 'string', enum: ['scheduled', 'draft'], description: 'draft saves without scheduling. Default scheduled.' },
      idempotency_key: str('Your own unique key for this post. Default derived from upload_id or the photos.'),
      dry_run: { type: 'boolean', description: 'Check everything and return the planned targets without saving.' },
    }, ['brand']),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: (args, call) => {
      need(args, 'brand')
      if (!args.upload_id && !Array.isArray(args.photos)) throw new ToolInputError('Give upload_id for a video, or photos')
      const fallback = args.upload_id ? `mcp-${String(args.upload_id)}` : `mcp-${(args.photos as { upload_id: string }[]).map(p => p.upload_id).join('-')}`
      return call('/ingest', { method: 'POST', body: { ...args, idempotency_key: args.idempotency_key ?? fallback.slice(0, 200) } })
    },
  },
  {
    name: 'list_schedule',
    title: 'List the schedule',
    description: 'Scheduled and past targets (one per post and account) in a time range, earliest first. Default the next 7 days, at most 62 days. Each target has an id used by reschedule and cancel_post.',
    inputSchema: object({
      from: time('Start of the range, default now.'),
      to: time('End of the range, default 7 days after from.'),
      brand: str('Brand slug.'),
      status: str('Comma separated statuses: draft, scheduled, blocked_unverified, publishing, published, failed, awaiting_manual, expired, cancelled.'),
    }),
    annotations: { readOnlyHint: true },
    run: (args, call) => call('/targets', { query: { from: args.from, to: args.to, brand: args.brand, status: args.status } }),
  },
  {
    name: 'get_post_status',
    title: 'Get post status',
    description: 'One post with the status of each account: scheduled, publishing, published (with post_url), failed (with error), awaiting_manual (TikTok inbox, the user must finish posting in the TikTok app before expires_at), and so on.',
    inputSchema: object({ content_id: str('Content id from create_post or list_schedule.') }, ['content_id']),
    annotations: { readOnlyHint: true },
    run: (args, call) => {
      need(args, 'content_id')
      return call(`/contents/${id(args.content_id)}`)
    },
  },
  {
    name: 'reschedule',
    title: 'Reschedule',
    description: 'Moves one target (one account of a post) to a new time. Only targets not sent yet can move. Returns a clash warning when the same account has another post within 30 minutes, the new time is saved anyway.',
    inputSchema: object({ target_id: str('Target id from list_schedule or get_post_status.'), scheduled_at: time('New time.') }, ['target_id', 'scheduled_at']),
    annotations: { readOnlyHint: false, idempotentHint: true },
    run: (args, call) => {
      need(args, 'target_id', 'scheduled_at')
      return call(`/targets/${id(args.target_id)}`, { method: 'PATCH', body: { scheduled_at: args.scheduled_at } })
    },
  },
  {
    name: 'cancel_post',
    title: 'Cancel a post',
    description: 'Cancels a post so it is not published. Give target_id to cancel one account only, or content_id to cancel every account of the post that is not published yet. Published posts are not removed from the platforms.',
    inputSchema: object({ content_id: str('Cancel every unsent account of this post.'), target_id: str('Cancel only this account.') }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (args, call) => {
      if (args.target_id) return await call(`/targets/${id(args.target_id)}/cancel`, { method: 'POST' })
      need(args, 'content_id')
      const { content } = await call(`/contents/${id(args.content_id)}`) as { content: { targets: { id: string, status: string }[] } }
      // Only cancellable statuses, matching the state machine in server/publishing/status.ts.
      const open = content.targets.filter(t => ['draft', 'scheduled', 'blocked_unverified'].includes(t.status))
      const cancelled: unknown[] = []
      const failed: { target_id: string, error: string }[] = []
      for (const t of open) {
        try {
          cancelled.push(((await call(`/targets/${t.id}/cancel`, { method: 'POST' })) as { target: unknown }).target)
        }
        catch (err) {
          failed.push({ target_id: t.id, error: err instanceof Error ? err.message : String(err) })
        }
      }
      return { content_id: args.content_id, cancelled, failed }
    },
  },
]
