// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// OpenAPI spec for the public /api/v1, the single source for /api/v1/openapi.json, the /docs page, the CLI and
// MCP. Every route in server/api/v1 must be listed here (checked by test/unit/openapi.test.ts). The text is in
// English because developers and tools like client generators read it.

type Schema = Record<string, unknown>

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const str = (description?: string, extra: Schema = {}): Schema => ({ type: 'string', ...(description ? { description } : {}), ...extra })
const nullable = (s: Schema): Schema => ({ ...s, type: [s.type as string, 'null'] })
const time = (description?: string) => str(description, { format: 'date-time' })
const int = (description?: string, extra: Schema = {}): Schema => ({ type: 'integer', ...(description ? { description } : {}), ...extra })
const bool = (description?: string): Schema => ({ type: 'boolean', ...(description ? { description } : {}) })
const arr = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) })
const obj = (properties: Record<string, Schema>, required: string[] = [], extra: Schema = {}): Schema => ({ type: 'object', properties, ...(required.length ? { required } : {}), ...extra })

const json = (schema: Schema, description = 'OK') => ({ description, content: { 'application/json': { schema } } })
const body = (schema: Schema, required = true) => ({ required, content: { 'application/json': { schema } } })
// Every operation can also answer 429 once its key goes over the rate limit.
const errors = (...codes: number[]) => Object.fromEntries([...codes, 429].map(c => [String(c), { $ref: `#/components/responses/E${c}` }]))

const PLATFORMS = ['youtube', 'instagram', 'facebook', 'tiktok', 'threads']
const TARGET_STATUSES = ['draft', 'scheduled', 'blocked_unverified', 'publishing', 'published', 'failed', 'awaiting_manual', 'expired', 'cancelled']
const timeInput = { oneOf: [time(), int('Milliseconds since the Unix epoch, UTC.')], description: 'ISO 8601 with a time zone (for example `2026-11-12T07:00:00+07:00`), or milliseconds UTC. A time without a zone is rejected.' }
const brandRef = str('Brand slug or id.')
const idParam = (name: string, description: string) => ({ name, in: 'path', required: true, schema: str(), description })

const schemas: Record<string, Schema> = {
  Error: obj({
    statusCode: int(),
    message: str('Same as data.code.'),
    data: obj({
      code: str('Stable machine-readable error code, for example `brand_not_found` or `invalid_input`.'),
      fields: obj({}, [], { additionalProperties: str(), description: 'Per-field error codes for `invalid_input`.' }),
    }, ['code'], { additionalProperties: true }),
  }, ['statusCode', 'data']),
  Channel: obj({
    id: str(),
    platform: str(undefined, { enum: PLATFORMS }),
    handle: nullable(str('Username, for example `@ohkokbisa`.')),
    name: str('Display name on the platform.'),
    default_time: str('Default posting time in the brand time zone, `HH:MM`.'),
    status: str('`reauth_required` means the user must reconnect the account in the dashboard.', { enum: ['active', 'reauth_required', 'disconnected'] }),
  }, ['id', 'platform', 'name', 'default_time', 'status']),
  Brand: obj({
    id: str(),
    slug: str('Used as `brand` in other requests.'),
    name: str(),
    timezone: str('IANA time zone, for example `Asia/Jakarta`.'),
    paused_at: nullable(time('Set while the brand is paused. Scheduled posts are held until it resumes.')),
    channels: arr(ref('Channel'), 'Accounts in this brand, in brand order.'),
  }, ['id', 'slug', 'name', 'timezone', 'paused_at', 'channels']),
  Account: obj({
    id: str(),
    platform: str(undefined, { enum: PLATFORMS }),
    handle: nullable(str()),
    name: str(),
    status: str(undefined, { enum: ['active', 'reauth_required', 'disconnected'] }),
    brands: arr(str(), 'Slugs of the brands that use this account.'),
  }, ['id', 'platform', 'name', 'status', 'brands']),
  Target: obj({
    id: str(),
    content_id: str(),
    platform: str(undefined, { enum: PLATFORMS }),
    format: str('`short`, `reels`, `feed`, `carousel`, or `story`.'),
    channel: nullable(obj({ id: str(), handle: nullable(str()), name: str() })),
    scheduled_at: time(),
    status: str(undefined, { enum: TARGET_STATUSES }),
    attempts: int(),
    error_code: nullable(str('Last error code, for example `token_expired`.')),
    error: nullable(str('Last error message from the platform.')),
    warning: nullable(str()),
    post_url: nullable(str('Link to the published post.')),
    published_at: nullable(time()),
    expires_at: nullable(time('TikTok inbox only. Confirm the post in the TikTok app before this time.')),
  }, ['id', 'content_id', 'platform', 'format', 'scheduled_at', 'status']),
  Content: obj({
    id: str(),
    kind: str(undefined, { enum: ['video', 'photo', 'carousel', 'story'] }),
    title: nullable(str()),
    text: nullable(str()),
    hashtags: nullable(str()),
    brand: nullable(obj({ id: str(), name: str() })),
    source: str('`api` or `manual` (created in the dashboard).', { enum: ['api', 'manual'] }),
    duration_sec: nullable({ type: 'number' }),
    photo_count: int(),
    media_deleted_at: nullable(time('Set after the retention period removed the media file. The post stays, retry is no longer possible.')),
    created_at: time(),
    targets: arr(ref('Target')),
  }, ['id', 'kind', 'created_at', 'targets']),
  Clash: obj({
    channel: str('Account handle or id.'),
    scheduled_at: time(),
    near: arr(obj({ content_id: nullable(str()), title: nullable(str()), brand: nullable(str()), scheduled_at: time() }), 'Other posts on the same account within 30 minutes. For a key limited to one brand, posts of other brands show only their time.'),
    suggestion: time('The nearest time with no other post within 30 minutes.'),
  }),
  Skipped: obj({ platform: str(), reasons: arr(str(), 'Codes such as `too_long`, `title_required`, or `instagram_skipped`.') }),
  Upload: obj({
    id: str(),
    filename: str(),
    size_bytes: int(),
    status: str(undefined, { enum: ['pending', 'ready', 'invalid'] }),
    info: nullable(obj({}, [], { description: 'MP4 details read from the file header, such as `duration_sec`, `video.width`, `video.codec`.', additionalProperties: true })),
    checks: nullable(obj({}, [], { description: 'Per-platform result, `{ ok, reasons }`, so you can see which platforms accept the video before posting.', additionalProperties: true })),
    error_code: nullable(str('Why the file is invalid, for example `not_mp4` or `no_moov`.')),
    created_at: time(),
  }),
}

const IngestText = obj({ title: str(), caption: str(), description: str('Alias of caption, for YouTube.') })

const paths: Record<string, Record<string, unknown>> = {
  '/brands': {
    get: {
      tags: ['Brands'], operationId: 'listBrands', summary: 'List brands',
      description: 'Brands this key can use, with their accounts and default times. A key limited to one brand sees only that brand.',
      responses: { 200: json(obj({ brands: arr(ref('Brand')) })), ...errors(401, 403) },
    },
  },
  '/brands/{brand}/pause': {
    post: {
      tags: ['Brands'], operationId: 'pauseBrand', summary: 'Pause a brand',
      description: 'Scheduled posts of this brand are held, not sent and not failed, until the brand resumes. Pausing a paused brand changes nothing.',
      parameters: [idParam('brand', 'Brand slug or id.')],
      responses: { 200: json(obj({ brand: str(), paused_at: time(), held: int('Scheduled targets now held.') })), ...errors(401, 403, 404) },
    },
  },
  '/brands/{brand}/resume': {
    post: {
      tags: ['Brands'], operationId: 'resumeBrand', summary: 'Resume a brand',
      description: 'Targets whose time passed during the pause are moved forward together with the later ones, by whole days, so the order and spacing stay the same. Use `dry_run` to see how many days and targets first.',
      parameters: [idParam('brand', 'Brand slug or id.')],
      requestBody: body(obj({ dry_run: bool('Only count, change nothing.') }), false),
      responses: {
        200: json({ oneOf: [
          obj({ brand: str(), days: int(), shifted: arr(str(), 'Target ids.'), skipped: arr(obj({ target_id: str(), code: str() })) }),
          obj({ dry_run: { const: true }, brand: str(), days: int(), count: int() }),
        ] }),
        ...errors(401, 403, 404),
      },
    },
  },
  '/accounts': {
    get: {
      tags: ['Brands'], operationId: 'listAccounts', summary: 'List accounts',
      description: 'Connected social accounts, without tokens, and the brands that use each one.',
      responses: { 200: json(obj({ accounts: arr(ref('Account')) })), ...errors(401, 403) },
    },
  },
  '/uploads': {
    post: {
      tags: ['Uploads'], operationId: 'createUpload', summary: 'Start a video upload',
      description: [
        'Asks for a place to upload one MP4, up to 5 GB. The video goes straight to storage, not through Posmed. The reply uses one of three modes.',
        '',
        '- `single`: `PUT` the whole file to `url` with `headers`.',
        '- `multipart`: `PUT` each `part_size` slice to its `parts[].url`, keep each `ETag` response header, then send them to complete.',
        '- `local` (server disk, CE Docker): `PUT` the whole file to `url` with `headers` and your `Authorization` header.',
        '',
        'Then call `POST /uploads/{id}/complete`. Upload URLs are valid for 2 hours.',
      ].join('\n'),
      requestBody: body(obj({ filename: str(), size: int('File size in bytes.'), content_type: str(undefined, { enum: ['video/mp4'] }) }, ['size', 'content_type'])),
      responses: {
        200: json(obj({
          id: str('Use as `upload_id` in ingest.'),
          mode: str(undefined, { enum: ['single', 'multipart', 'local'] }),
          url: str(),
          method: str(undefined, { enum: ['PUT'] }),
          headers: obj({}, [], { additionalProperties: str() }),
          parts: arr(obj({ part_number: int(), url: str() })),
          part_size: int(),
        }, ['id', 'mode', 'method', 'headers'])),
        ...errors(401, 403, 409, 422),
      },
    },
  },
  '/uploads/{id}/file': {
    put: {
      tags: ['Uploads'], operationId: 'putUploadFile', summary: 'Upload file body (server disk)',
      description: 'Only for `local` mode. The body is the raw file and `Content-Length` must match the size given when the upload started.',
      parameters: [idParam('id', 'Upload id.')],
      requestBody: { required: true, content: { 'video/mp4': { schema: str(undefined, { format: 'binary' }) } } },
      responses: { 200: json(obj({ ok: bool() })), ...errors(401, 404, 409, 422) },
    },
  },
  '/uploads/{id}/complete': {
    post: {
      tags: ['Uploads'], operationId: 'completeUpload', summary: 'Finish a video upload',
      description: 'Joins multipart parts, checks the file size, and reads the MP4 header to check it against each platform. `status` becomes `ready` or `invalid`. Calling it again returns the same result.',
      parameters: [idParam('id', 'Upload id.')],
      requestBody: body(obj({ parts: arr(obj({ part_number: int(), etag: str() }), 'Multipart mode only, every part in order.') }), false),
      responses: { 200: json(obj({ upload: ref('Upload') })), ...errors(401, 404, 409, 422) },
    },
  },
  '/uploads/{id}': {
    delete: {
      tags: ['Uploads'], operationId: 'deleteUpload', summary: 'Delete an upload',
      description: 'Deletes the upload and its file. Rejected with `upload_in_use` once a post uses it. Unused uploads are also cleaned up automatically after 3 days.',
      parameters: [idParam('id', 'Upload id.')],
      responses: { 200: json(obj({ ok: bool() })), ...errors(401, 404, 409) },
    },
  },
  '/uploads/cover': {
    post: {
      tags: ['Uploads'], operationId: 'uploadCover', summary: 'Upload a cover image',
      description: 'The body is the raw JPEG or PNG file, up to 2 MB. Use the reply `id` as `cover_upload_id` in ingest. Covers are set on YouTube and Facebook. TikTok always uses the first frame.',
      requestBody: { required: true, content: { 'image/jpeg': { schema: str(undefined, { format: 'binary' }) }, 'image/png': { schema: str(undefined, { format: 'binary' }) } } },
      responses: { 200: json(obj({ id: str(), content_type: str(), width: int(), height: int(), size_bytes: int() })), ...errors(401, 409, 422) },
    },
  },
  '/uploads/photo': {
    post: {
      tags: ['Uploads'], operationId: 'uploadPhoto', summary: 'Upload a photo',
      description: 'The body is one raw JPEG, up to 8 MB and 4096 px on the longest side. Use the reply `id` in `photos` in ingest. Upload a cropped or padded copy the same way and pass it as `instagram_upload_id` when the original is outside the Instagram ratio, 4:5 to 1.91:1.',
      requestBody: { required: true, content: { 'image/jpeg': { schema: str(undefined, { format: 'binary' }) } } },
      responses: { 200: json(obj({ id: str(), width: int(), height: int(), size_bytes: int() })), ...errors(401, 409, 422) },
    },
  },
  '/ingest': {
    post: {
      tags: ['Posts'], operationId: 'ingest', summary: 'Create a post',
      description: [
        'Creates a post from an uploaded video (`upload_id`) or from photos (`photos`), with one target per account in the brand. Each account posts at its default time on `publish_date`, unless `schedule` or `accounts` set another time.',
        '',
        'Sending the same `idempotency_key` again returns the existing post with `duplicate: true`, so retries are safe. Reusing a key that already belongs to another brand is rejected with `idempotency_key_conflict`.',
        '',
        '`title` is required when there is a YouTube target. `text` is required unless every target platform has its own caption. Accounts that cannot take this post (for example a video too long for Shorts) are listed in `skipped`, the rest are still created.',
        '',
        '`dry_run: true` runs every check and returns the targets that would be created, without saving anything.',
      ].join('\n'),
      requestBody: body(obj({
        brand: brandRef,
        idempotency_key: str('Your own unique key for this post, up to 200 characters.'),
        upload_id: str('Video upload id. Required for a video post.'),
        photos: arr(obj({ upload_id: str(), instagram_upload_id: str('Optional Instagram copy, cropped or padded to 4:5 to 1.91:1.') }, ['upload_id']), '1 photo posts to the feed, 2 to 10 as a carousel. Only Instagram and Facebook take photos.'),
        cover_upload_id: str(),
        publish_date: str('Date in the brand time zone, `YYYY-MM-DD`. Defaults to today in the brand time zone.', { format: 'date' }),
        status: str('`draft` keeps the targets unscheduled.', { enum: ['scheduled', 'draft'], default: 'scheduled' }),
        title: str('YouTube title.'),
        text: str('Main caption, used by every platform without its own.'),
        hashtags: str('For example `#a #b`.'),
        youtube: IngestText, instagram: IngestText, facebook: IngestText, tiktok: obj({
          caption: str(),
          privacy: str('Must be one the TikTok account allows.', { enum: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] }),
          allow_comment: bool(), allow_duet: bool(), allow_stitch: bool(), brand_organic: bool(), brand_content: bool(), aigc: bool(),
        }),
        threads: IngestText,
        schedule: obj({}, [], { additionalProperties: str('`HH:MM`'), description: 'Time per platform, for example `{ "youtube": "07:00" }`.' }),
        platforms: arr(str(undefined, { enum: PLATFORMS }), 'Only post to these platforms.'),
        accounts: obj({}, [], {
          description: 'Per account overrides, keyed by handle (with or without @) or account id. Account text comes before platform text, then the main text.',
          additionalProperties: obj({ enabled: bool(), time: str('`HH:MM`'), title: str(), caption: str(), format: str('Instagram only. A Story takes one photo or a video up to 60 seconds, without caption.', { enum: ['story'] }) }),
        }),
        dry_run: bool(),
      }, ['brand', 'idempotency_key'])),
      responses: {
        201: json(obj({
          content_id: str(),
          duplicate: bool(),
          targets: arr(obj({ id: str(), platform: str(), channel: nullable(str()), scheduled_at: time(), status: str() })),
          skipped: arr(ref('Skipped')),
          clashes: arr(ref('Clash'), 'Warnings only: the post is saved.'),
        }), 'Created'),
        200: json(obj({ content_id: str(), duplicate: { const: true }, targets: arr(obj({})), skipped: arr(ref('Skipped')), clashes: arr(ref('Clash')) }), 'Duplicate idempotency key, or dry run'),
        ...errors(400, 401, 403, 404, 409, 422),
      },
    },
  },
  '/contents': {
    get: {
      tags: ['Posts'], operationId: 'listContents', summary: 'List posts',
      description: 'Latest posts first, each with its targets.',
      parameters: [
        { name: 'brand', in: 'query', schema: str(), description: 'Brand slug or id.' },
        { name: 'limit', in: 'query', schema: int(undefined, { minimum: 1, maximum: 100, default: 20 }) },
      ],
      responses: { 200: json(obj({ contents: arr(ref('Content')) })), ...errors(401, 403, 404, 422) },
    },
  },
  '/contents/{id}': {
    get: {
      tags: ['Posts'], operationId: 'getContent', summary: 'Get a post',
      description: 'One post with the status of every target, for example to check that it was published.',
      parameters: [idParam('id', 'Content id, from ingest.')],
      responses: { 200: json(obj({ content: ref('Content') })), ...errors(401, 404) },
    },
    delete: {
      tags: ['Posts'], operationId: 'deleteContent', summary: 'Delete a post',
      description: 'Deletes the post and its schedule. Unsent targets are not posted. Published posts stay on the platforms. Rejected with `content_publishing` while a target is being sent.',
      parameters: [idParam('id', 'Content id.')],
      responses: { 200: json(obj({ deleted: { const: true } })), ...errors(401, 404, 409) },
    },
  },
  '/targets': {
    get: {
      tags: ['Schedule'], operationId: 'listTargets', summary: 'List the schedule',
      description: 'Targets in a time range, earliest first. Defaults to the next 7 days. The range can be up to 62 days.',
      parameters: [
        { name: 'from', in: 'query', schema: str(), description: 'ISO 8601 with a time zone, or milliseconds UTC. Default now.' },
        { name: 'to', in: 'query', schema: str(), description: 'Default 7 days after `from`.' },
        { name: 'brand', in: 'query', schema: str(), description: 'Brand slug or id.' },
        { name: 'status', in: 'query', schema: str(), description: `Comma separated, from ${TARGET_STATUSES.map(s => `\`${s}\``).join(', ')}.` },
      ],
      responses: {
        200: json(obj({ from: time(), to: time(), targets: arr({ allOf: [ref('Target'), obj({ title: nullable(str()), brand: nullable(obj({ id: str(), name: str() })) })] }) })),
        ...errors(401, 403, 404, 422),
      },
    },
  },
  '/targets/{id}': {
    patch: {
      tags: ['Schedule'], operationId: 'rescheduleTarget', summary: 'Reschedule a target',
      description: 'Moves one target to a new time. Only targets not sent yet (`draft`, `scheduled`, `blocked_unverified`) can move. `clash` warns when the same account has another post within 30 minutes, the new time is saved anyway.',
      parameters: [idParam('id', 'Target id.')],
      requestBody: body(obj({ scheduled_at: timeInput }, ['scheduled_at'])),
      responses: { 200: json(obj({ target: ref('Target'), clash: nullable(obj({ scheduled_at: time(), near: arr(obj({})), suggestion: time() })) })), ...errors(401, 404, 409, 422) },
    },
  },
  '/targets/{id}/cancel': {
    post: {
      tags: ['Schedule'], operationId: 'cancelTarget', summary: 'Cancel a target',
      description: 'Cancels one target that is not published yet. Other targets of the same post keep going.',
      parameters: [idParam('id', 'Target id.')],
      responses: { 200: json(obj({ target: ref('Target') })), ...errors(401, 404, 409) },
    },
  },
  '/targets/{id}/retry': {
    post: {
      tags: ['Schedule'], operationId: 'retryTarget', summary: 'Retry a target',
      description: 'Sends a failed or expired target again. Rejected with `media_deleted` when retention already removed the media file.',
      parameters: [idParam('id', 'Target id.')],
      responses: { 200: json(obj({ target: ref('Target') })), ...errors(401, 404, 409) },
    },
  },
  '/targets/bulk-shift': {
    post: {
      tags: ['Schedule'], operationId: 'bulkShiftTargets', summary: 'Shift many targets',
      description: 'Moves every target not sent yet in a time range by whole days, keeping their times. Targets that would land in the past or beyond the schedule horizon are skipped with a reason. Use `dry_run` to count first.',
      requestBody: body(obj({
        days: int('Whole days, not 0, up to 365 either way.'),
        from: { ...timeInput, description: 'Start of the range. Default now.' },
        to: { ...timeInput, description: 'End of the range. Default no end.' },
        brand: brandRef,
        platforms: arr(str(undefined, { enum: PLATFORMS })),
        dry_run: bool(),
      }, ['days'])),
      responses: { 200: json(obj({ dry_run: bool(), count: int(), shifted: arr(str()), skipped: arr(obj({ target_id: str(), code: str() })) })), ...errors(401, 403, 404, 422) },
    },
  },
  '/quota': {
    get: {
      tags: ['Account'], operationId: 'getQuota', summary: 'Plan limits and quota',
      description: 'Limits of the workspace owner plan (`null` means no limit) and the YouTube upload quota for today. The YouTube quota is per Google project and resets at midnight Pacific time.',
      responses: {
        200: json(obj({
          plan: nullable(str()),
          limits: obj({
            posts_per_month: nullable(int()), posts_per_day: nullable(int()), max_brands: nullable(int()), max_channels: nullable(int()),
            max_video_mb: nullable(int()), storage_mb: nullable(int()), retention_days: nullable(int()), schedule_horizon_days: int(),
          }),
          youtube: nullable(obj({ uploads_today: int(), daily_limit: int(), exhausted: bool(), resets_at: time() })),
        })),
        ...errors(401, 403),
      },
    },
  },
  '/openapi.json': {
    get: {
      tags: ['Account'], operationId: 'getOpenApi', summary: 'This specification',
      security: [],
      responses: { 200: json(obj({}, [], { additionalProperties: true })) },
    },
  },
}

// Outgoing webhook deliveries, registered in Pengaturan › Webhook, not through the API.
const webhookPayload = (event: string, status: string) => obj({
  version: { const: 1 },
  id: str('Delivery id. The same on every retry, use it to ignore duplicates.'),
  event: { const: event },
  created_at: time('When the event happened.'),
  data: obj({
    target_id: str(), content_id: str(), channel_id: nullable(str()), brand: nullable(str('Brand slug.')), title: nullable(str()),
    platform: str(undefined, { enum: PLATFORMS }), format: nullable(str()), account: nullable(str('Handle or name of the account.')),
    status: { const: status }, scheduled_at: nullable(time()), published_at: nullable(time()),
    external_post_id: nullable(str('Post id on the platform.')), post_url: nullable(str()),
    error_code: nullable(str('Only for target.failed.')), error: nullable(str('Only for target.failed.')),
    expires_at: nullable(time('Only for target.awaiting_manual: finish the post in the TikTok app before this time.')),
  }),
}, ['version', 'id', 'event', 'created_at', 'data'])
const webhookHeaders = {
  'X-Posmed-Signature': { schema: str(), description: '`t=<unix seconds>,v1=<hex HMAC SHA-256 of "<t>.<raw body>" with the webhook secret>`. Compare in constant time and reject old timestamps.' },
  'X-Posmed-Event': { schema: str() },
  'X-Posmed-Delivery': { schema: str(), description: 'Same as `id` in the body.' },
}
const webhookOp = (event: string, status: string, summary: string, description: string) => ({
  post: {
    tags: ['Webhooks'], operationId: `webhook_${event.replace('.', '_')}`, summary, description,
    parameters: Object.entries(webhookHeaders).map(([name, h]) => ({ name, in: 'header', required: true, ...h })),
    requestBody: body(webhookPayload(event, status)),
    responses: { '2XX': { description: 'Received. Any other answer, or no answer within 10 seconds, is retried after 1 minute, 10 minutes, and 1 hour.' } },
  },
})
const webhookDefs = {
  'target.published': webhookOp('target.published', 'published', 'Post published', 'A post went live on one account. `post_url` links to it.'),
  'target.failed': webhookOp('target.failed', 'failed', 'Post failed', 'Sending to one account failed after all retries, or cannot be retried. `error_code` says why.'),
  'target.awaiting_manual': webhookOp('target.awaiting_manual', 'awaiting_manual', 'TikTok post waits in the inbox', 'The video is in the TikTok inbox of the account and must be finished in the TikTok app before `expires_at`.'),
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ref('Error') } } })

export function openApiSpec(version: string, serverUrl?: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Posmed API',
      version,
      description: [
        'Schedule short videos and photo posts to YouTube, Instagram, Facebook, and TikTok from scripts, CI, or agents.',
        '',
        'Authenticate with an API key from **Settings › API**: `Authorization: Bearer pm_…`. A key belongs to one workspace and can be limited to one brand. Data of other brands answers 404.',
        '',
        'Fields are snake_case and times are ISO 8601 UTC. Errors carry a stable code in `data.code`.',
        '',
        'Rate limits, per API key, 120 requests per minute, and 30 per minute for uploads and ingest. Every reply carries `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Over the limit the reply is 429 `rate_limited` with a `Retry-After` header in seconds. Self-hosted servers can change the numbers.',
      ].join('\n'),
    },
    servers: [{ url: `${serverUrl ?? ''}/api/v1` }],
    security: [{ apiKey: [] }],
    tags: [
      { name: 'Posts', description: 'Create, read, and delete posts.' },
      { name: 'Uploads', description: 'Upload videos, covers, and photos before creating a post.' },
      { name: 'Schedule', description: 'Read and change when each account posts.' },
      { name: 'Brands', description: 'Brands, their accounts, and pausing.' },
      { name: 'Account', description: 'Quota and this specification.' },
      { name: 'Webhooks', description: 'Requests Posmed sends to your URL. Add a webhook in Settings › Webhooks, where the signing secret is shown once.' },
    ],
    paths,
    webhooks: webhookDefs,
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'API key starting with `pm_`.' } },
      schemas,
      responses: {
        E400: errorResponse('Body is not valid JSON (`invalid_json`).'),
        E401: errorResponse('Missing, wrong, or revoked API key (`invalid_api_key`).'),
        E403: errorResponse('The plan has no API access (`api_not_in_plan`), or the key is limited to another brand (`brand_not_allowed`).'),
        E404: errorResponse('Not found, or belongs to a brand this key cannot use.'),
        E409: errorResponse('The current state does not allow it, for example `target_locked`, `storage_not_verified`, or `content_publishing`.'),
        E429: errorResponse('Too many requests for this key (`rate_limited`). Wait the number of seconds in the `Retry-After` header.'),
        E422: errorResponse('Invalid input (`invalid_input` with `fields`), or a rule such as `time_in_past` or `time_too_far`.'),
      },
    },
  }
}

// Paths and methods in the spec, for the completeness test.
export function specOperations() {
  return Object.entries(paths).flatMap(([path, ops]) => Object.keys(ops).map(method => `${method.toUpperCase()} ${path}`))
}
