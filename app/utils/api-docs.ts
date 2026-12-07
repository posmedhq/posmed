// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Content for the "Bantuan & API" page, in two languages: step-by-step guides, CLI, and MCP. The full reference for
// every endpoint is at /docs, built from the OpenAPI spec. {ORIGIN} is replaced with the address of the server
// currently open.

type Text = { id: string, en: string }
export interface DocBlock {
  // Paragraph, list, code, or field table.
  p?: Text
  list?: Text[]
  code?: string
  // Code samples per language, shown as tabs. None of them need extra libraries.
  samples?: { lang: 'curl' | 'php' | 'node' | 'python', code: string }[]
  // Samples with free-form tabs, for example one per client app. The tab choice isn't remembered.
  tabs?: { label: string, code: string }[]
  fields?: { name: string, required?: boolean, desc: Text }[]
}
// group picks the table of contents group. method and path are set for endpoints and shown as a badge.
export interface DocSection { id: string, title: Text, group: 'guide' | 'endpoint' | 'more', icon?: string, method?: 'GET' | 'POST', path?: string, blocks: DocBlock[] }

export const API_DOCS: DocSection[] = [
  {
    id: 'mulai-cepat',
    group: 'guide', icon: 'lucide:rocket',
    title: { id: 'Mulai cepat', en: 'Quick start' },
    blocks: [
      { p: { id: 'Empat langkah: minta izin unggah, kirim video ke alamat yang diberikan, selesaikan upload, lalu buat jadwal lewat ingest. Contoh di bawah tidak butuh library tambahan, dan untuk video sampai 100 MB (di atasnya lihat Unggah video). Tanpa publish_date, video tayang hari ini pada jam default tiap akun di brand.', en: 'Four steps: request an upload, send the video to the returned URL, finish the upload, then create the schedule with ingest. The examples below need no extra libraries and handle videos up to 100 MB (see Upload a video for larger ones). Without publish_date, the video goes out today at each account\'s default time in the brand.' } },
      { samples: [
        { lang: 'curl', code: `# 1. Minta izin unggah
curl -X POST {ORIGIN}/api/v1/uploads \\
  -H "Authorization: Bearer $POSMED_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"filename":"es-batu-bening.mp4","size":18874368,"content_type":"video/mp4"}'

# 2. Kirim video ke url dari langkah 1. Mode local juga butuh header Authorization di atas,
#    mode single (bucket) tanpa header itu.
curl -X PUT "<url>" -H "Content-Type: video/mp4" --data-binary @es-batu-bening.mp4

# 3. Selesaikan upload, video dicek untuk tiap platform
curl -X POST {ORIGIN}/api/v1/uploads/<id>/complete \\
  -H "Authorization: Bearer $POSMED_API_KEY"

# 4. Buat jadwal untuk semua akun di brand
curl -X POST {ORIGIN}/api/v1/ingest \\
  -H "Authorization: Bearer $POSMED_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"brand":"ohkokbisa","upload_id":"<id>","idempotency_key":"ohkokbisa-2026-11-13",
       "publish_date":"2026-11-13","title":"Kenapa es batu bening?",
       "text":"Kenapa es batu di kafe bening? #ohkokbisa #faktasains"}'` },
        { lang: 'php', code: `<?php
// Tanpa library tambahan, memakai ekstensi curl bawaan PHP.
$origin = '{ORIGIN}';
$key = getenv('POSMED_API_KEY');
$file = 'es-batu-bening.mp4';

function api(string $method, string $url, string $key, ?array $json = null): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key, 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => $json === null ? null : json_encode($json),
    ]);
    $body = json_decode(curl_exec($ch), true);
    curl_close($ch);
    return $body ?? [];
}

// 1. Minta izin unggah
$up = api('POST', "$origin/api/v1/uploads", $key, ['filename' => $file, 'size' => filesize($file), 'content_type' => 'video/mp4']);

// 2. Kirim video ke url (mode single atau local)
$ch = curl_init($up['url']);
curl_setopt_array($ch, [
    CURLOPT_PUT => true,
    CURLOPT_INFILE => fopen($file, 'rb'),
    CURLOPT_INFILESIZE => filesize($file),
    // API key hanya untuk mode local. URL presigned bucket menolak header Authorization tambahan.
    CURLOPT_HTTPHEADER => $up['mode'] === 'local' ? ['Content-Type: video/mp4', 'Authorization: Bearer ' . $key] : ['Content-Type: video/mp4'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($ch);
curl_close($ch);

// 3. Selesaikan upload
api('POST', "$origin/api/v1/uploads/{$up['id']}/complete", $key);

// 4. Buat jadwal
$res = api('POST', "$origin/api/v1/ingest", $key, [
    'brand' => 'ohkokbisa',
    'upload_id' => $up['id'],
    'idempotency_key' => 'ohkokbisa-2026-11-13',
    'publish_date' => '2026-11-13',
    'title' => 'Kenapa es batu bening?',
    'text' => 'Kenapa es batu di kafe bening? #ohkokbisa #faktasains',
]);
print_r($res);` },
        { lang: 'node', code: `// Tanpa library tambahan, memakai fetch bawaan Node.js 18 ke atas.
import { readFile, stat } from 'node:fs/promises'

const origin = '{ORIGIN}'
const key = process.env.POSMED_API_KEY
const file = 'es-batu-bening.mp4'
const auth = { Authorization: \`Bearer \${key}\` }
const api = (path, body) => fetch(origin + path, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
}).then(r => r.json())

// 1. Minta izin unggah
const { size } = await stat(file)
const up = await api('/api/v1/uploads', { filename: file, size, content_type: 'video/mp4' })

// 2. Kirim video ke url (mode single atau local)
// API key hanya untuk mode local. URL presigned bucket menolak header Authorization tambahan.
await fetch(up.url, { method: 'PUT', headers: { ...up.headers, ...(up.mode === 'local' ? auth : {}) }, body: await readFile(file) })

// 3. Selesaikan upload
await api(\`/api/v1/uploads/\${up.id}/complete\`)

// 4. Buat jadwal
const res = await api('/api/v1/ingest', {
  brand: 'ohkokbisa',
  upload_id: up.id,
  idempotency_key: 'ohkokbisa-2026-11-13',
  publish_date: '2026-11-13',
  title: 'Kenapa es batu bening?',
  text: 'Kenapa es batu di kafe bening? #ohkokbisa #faktasains',
})
console.log(res)` },
        { lang: 'python', code: `# Tanpa library tambahan, memakai urllib dari standard library Python 3.
import json, os, urllib.request

origin = '{ORIGIN}'
key = os.environ['POSMED_API_KEY']
path = 'es-batu-bening.mp4'
auth = {'Authorization': f'Bearer {key}'}

def api(url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(origin + url, data=data, method='POST',
                                 headers={**auth, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req) as r:
        return json.load(r)

# 1. Minta izin unggah
up = api('/api/v1/uploads', {'filename': path, 'size': os.path.getsize(path), 'content_type': 'video/mp4'})

# 2. Kirim video ke url (mode single atau local)
with open(path, 'rb') as f:
    # API key hanya untuk mode local. URL presigned bucket menolak header Authorization tambahan.
    req = urllib.request.Request(up['url'], data=f.read(), method='PUT',
                                 headers={**up['headers'], **(auth if up['mode'] == 'local' else {})})
    urllib.request.urlopen(req).close()

# 3. Selesaikan upload
api(f"/api/v1/uploads/{up['id']}/complete")

# 4. Buat jadwal
res = api('/api/v1/ingest', {
    'brand': 'ohkokbisa',
    'upload_id': up['id'],
    'idempotency_key': 'ohkokbisa-2026-11-13',
    'publish_date': '2026-11-13',
    'title': 'Kenapa es batu bening?',
    'text': 'Kenapa es batu di kafe bening? #ohkokbisa #faktasains',
})
print(res)` },
      ] },
    ],
  },
  {
    id: 'autentikasi',
    group: 'guide', icon: 'lucide:key-round',
    title: { id: 'Autentikasi', en: 'Authentication' },
    blocks: [
      { p: { id: 'Semua endpoint memakai API key di header Authorization: Bearer. Buat key di Pengaturan › API. Key bisa dibatasi ke satu brand, dan key itu hanya bisa membuat jadwal untuk brand tersebut.', en: 'Every endpoint uses an API key in the Authorization: Bearer header. Create keys in Settings › API. A key can be limited to one brand, and then it can only schedule for that brand.' } },
      { code: 'Authorization: Bearer pm_xxxxxxxxxxxxxxxxxxxxxxxx' },
    ],
  },
  {
    id: 'brands',
    group: 'endpoint', method: 'GET', path: '/api/v1/brands',
    title: { id: 'GET /api/v1/brands', en: 'GET /api/v1/brands' },
    blocks: [
      { p: { id: 'Daftar brand yang bisa dipakai key ini, beserta akun dan jam default-nya. slug dipakai sebagai brand di ingest.', en: 'Brands this key can use, with their accounts and default times. Use slug as brand in ingest.' } },
      { code: `{
  "brands": [{
    "slug": "ohkokbisa", "name": "Oh Kok Bisa", "timezone": "Asia/Jakarta",
    "channels": [
      { "platform": "youtube", "handle": "@ohkokbisa", "name": "Oh Kok Bisa", "default_time": "07:00", "status": "active" },
      { "platform": "tiktok", "handle": "@ohkokbisa", "name": "Oh Kok Bisa", "default_time": "19:00", "status": "active" }
    ]
  }]
}` },
    ],
  },
  {
    id: 'unggah',
    group: 'endpoint', method: 'POST', path: '/api/v1/uploads',
    title: { id: 'Unggah video', en: 'Upload a video' },
    blocks: [
      { p: { id: 'POST /api/v1/uploads dengan filename, size (byte), dan content_type video/mp4, maksimal 5 GB. Video dikirim langsung ke penyimpanan, bukan lewat Posmed. Balasannya salah satu dari tiga mode.', en: 'POST /api/v1/uploads with filename, size (bytes), and content_type video/mp4, up to 5 GB. The video goes straight to storage, not through Posmed. The reply uses one of three modes.' } },
      { list: [
        { id: 'single, untuk file sampai 100 MB di bucket. PUT seluruh file ke url dengan header yang diberikan.', en: 'single, for files up to 100 MB in a bucket. PUT the whole file to url with the given headers.' },
        { id: 'multipart, untuk file di atas 100 MB di bucket. PUT tiap potongan part_size byte ke parts[].url sesuai urutan part_number, simpan header ETag setiap potongan.', en: 'multipart, for files over 100 MB in a bucket. PUT each part_size-byte piece to parts[].url in part_number order, and keep each piece\'s ETag header.' },
        { id: 'local, untuk penyimpanan disk server. PUT seluruh file ke url, dengan API key yang sama di header Authorization.', en: 'local, for server disk storage. PUT the whole file to url, with the same API key in the Authorization header.' },
      ] },
      { p: { id: 'Setelah terkirim, POST /api/v1/uploads/{id}/complete. Untuk multipart, kirim {"parts":[{"part_number":1,"etag":"..."}]}. Video dibaca header MP4-nya dan dicek terhadap batas tiap platform. Hasilnya status ready atau invalid, beserta checks per platform. URL unggah berlaku 2 jam. Supaya penyimpanan tidak bengkak, upload yang tidak diselesaikan dihapus setelah 24 jam, upload yang gagal cek setelah 24 jam, dan upload yang selesai tapi tidak dipakai ingest setelah 3 hari. DELETE /api/v1/uploads/{id} membatalkan upload.', en: 'Once sent, POST /api/v1/uploads/{id}/complete. For multipart, send {"parts":[{"part_number":1,"etag":"..."}]}. The MP4 header is read and checked against each platform\'s limits. The result is status ready or invalid, with checks per platform. Upload URLs last 2 hours. To keep storage from growing, unfinished uploads are deleted after 24 hours, uploads that failed the checks after 24 hours, and finished uploads never used by ingest after 3 days. DELETE /api/v1/uploads/{id} cancels an upload.' } },
    ],
  },
  {
    id: 'cover',
    group: 'endpoint', method: 'POST', path: '/api/v1/uploads/cover',
    title: { id: 'Cover', en: 'Cover' },
    blocks: [
      { p: { id: 'POST /api/v1/uploads/cover dengan isi file mentah JPEG atau PNG, maksimal 2 MB, dan Content-Type yang sesuai. Balasannya id, dipakai sebagai cover_upload_id di ingest. Cover dipasang di YouTube dan Facebook. TikTok selalu memakai frame pertama video.', en: 'POST /api/v1/uploads/cover with the raw JPEG or PNG file, up to 2 MB, and a matching Content-Type. The reply has an id to use as cover_upload_id in ingest. Covers are set on YouTube and Facebook. TikTok always uses the first frame.' } },
      { p: { id: 'Foto untuk postingan foto lewat POST /api/v1/uploads/photo dengan isi file JPEG mentah, maksimal 8 MB, sisi terpendek minimal 320 px. Instagram mengunduh foto dari URL, jadi foto Instagram butuh penyimpanan bucket, bukan disk server.', en: 'Photos for photo posts go through POST /api/v1/uploads/photo with the raw JPEG file, up to 8 MB, shortest side at least 320 px. Instagram downloads photos from a URL, so Instagram photos need bucket storage, not the server disk.' } },
      { code: `curl -X POST {ORIGIN}/api/v1/uploads/cover \\
  -H "Authorization: Bearer $POSMED_API_KEY" \\
  -H "Content-Type: image/jpeg" --data-binary @cover.jpg` },
    ],
  },
  {
    id: 'ingest',
    group: 'endpoint', method: 'POST', path: '/api/v1/ingest',
    title: { id: 'POST /api/v1/ingest', en: 'POST /api/v1/ingest' },
    blocks: [
      { p: { id: 'Membuat satu video dan jadwal untuk tiap akun di brand. Request ulang dengan idempotency_key yang sama mengembalikan video yang sudah ada (200, duplicate true) tanpa membuat duplikat. Video baru dibalas 201.', en: 'Creates one video and a schedule for each account in the brand. Repeating a request with the same idempotency_key returns the existing video (200, duplicate true) without creating a duplicate. A new video returns 201.' } },
      { fields: [
        { name: 'brand', required: true, desc: { id: 'slug brand dari GET /api/v1/brands.', en: 'Brand slug from GET /api/v1/brands.' } },
        { name: 'upload_id', required: true, desc: { id: 'id upload video yang sudah ready. Untuk postingan foto, pakai photos.', en: 'A ready video upload id. For photo posts, use photos instead.' } },
        { name: 'photos', desc: { id: 'Postingan foto, 1 sampai 10 foto dari POST /api/v1/uploads/photo: [{"upload_id":"...","instagram_upload_id":"..."}]. instagram_upload_id opsional, versi foto yang sudah dipotong ke rasio 4:5 sampai 1.91:1. Tanpa itu, Instagram dilewati kalau rasio foto di luar batas. Satu foto jadi post feed, lebih dari satu jadi carousel. YouTube dan TikTok dilewati.', en: 'Photo post, 1 to 10 photos from POST /api/v1/uploads/photo: [{"upload_id":"...","instagram_upload_id":"..."}]. instagram_upload_id is optional, a version already cropped to a 4:5 to 1.91:1 ratio. Without it, Instagram is skipped when the photo ratio is out of range. One photo becomes a feed post, more become a carousel. YouTube and TikTok are skipped.' } },
        { name: 'idempotency_key', required: true, desc: { id: 'Kunci unik dari sistem pemanggil, misalnya ohkokbisa-2026-11-13.', en: 'A unique key from the caller, for example ohkokbisa-2026-11-13.' } },
        { name: 'publish_date', desc: { id: 'YYYY-MM-DD dalam zona waktu brand, dari hari ini sampai batas jadwal paket. Tanpa ini, hari ini.', en: 'YYYY-MM-DD in the brand time zone, from today up to the plan\'s scheduling limit. Defaults to today.' } },
        { name: 'title', desc: { id: 'Judul YouTube, maksimal 100 karakter. Wajib kalau ada akun YouTube tanpa judul sendiri.', en: 'YouTube title, up to 100 characters. Required when a YouTube account has no title of its own.' } },
        { name: 'text', desc: { id: 'Caption utama untuk semua platform. Tulis hashtag langsung di sini.', en: 'Main caption for every platform. Write hashtags right here.' } },
        { name: 'hashtags', desc: { id: 'Opsional, ditempel di akhir caption tanpa dobel kalau sudah ada di text.', en: 'Optional, appended to the caption without duplicating ones already in text.' } },
        { name: 'cover_upload_id', desc: { id: 'id dari POST /api/v1/uploads/cover.', en: 'id from POST /api/v1/uploads/cover.' } },
        { name: 'status', desc: { id: 'scheduled (bawaan) atau draft. Draft cukup berisi video, teks dicek saat dijadwalkan.', en: 'scheduled (default) or draft. A draft only needs the video, text is checked when scheduled.' } },
        { name: 'platforms', desc: { id: 'Daftar platform yang dipakai, misalnya ["youtube","tiktok"]. Tanpa ini, semua akun di brand.', en: 'Platforms to use, for example ["youtube","tiktok"]. Defaults to every account in the brand.' } },
        { name: 'schedule', desc: { id: 'Jam per platform, misalnya {"youtube":"07:00"}. Tanpa ini, jam default akun.', en: 'Time per platform, for example {"youtube":"07:00"}. Defaults to each account\'s time.' } },
        { name: 'youtube, instagram, facebook, tiktok', desc: { id: 'Teks khusus untuk semua akun di platform itu: title dan description untuk YouTube, caption untuk yang lain.', en: 'Text for every account on that platform: title and description for YouTube, caption for the others.' } },
        { name: 'tiktok.privacy', desc: { id: 'PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, atau SELF_ONLY, beserta allow_comment, allow_duet, allow_stitch. Tanpa privasi, target TikTok masuk draft dan dijadwalkan dari dashboard.', en: 'PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, or SELF_ONLY, with allow_comment, allow_duet, allow_stitch. Without privacy, TikTok targets become drafts to schedule from the dashboard.' } },
        { name: 'accounts', desc: { id: 'Teks dan jam per akun, kunci username (dengan atau tanpa @) atau id akun: {"@jitilabs":{"title":"...","caption":"...","time":"08:00","enabled":true}}. Didahulukan dari teks platform. Tambahkan "format":"story" untuk menayangkan akun Instagram sebagai Story (video sampai 60 detik atau satu foto, tanpa caption).', en: 'Text and time per account, keyed by username (with or without @) or account id: {"@jitilabs":{"title":"...","caption":"...","time":"08:00","enabled":true}}. Takes priority over platform text. Add "format":"story" to post an Instagram account as a Story (video up to 60 seconds or one photo, no caption).' } },
        { name: 'dry_run', desc: { id: 'true untuk mencoba saja. Semua validasi dijalankan dan balasannya berisi target yang akan dibuat (200, dry_run true), tanpa menyimpan video, jadwal, atau log. Upload tetap bisa dipakai untuk ingest sungguhan sesudahnya.', en: 'true to try only. Every check runs and the reply lists the targets that would be created (200, dry_run true), without saving the video, schedule, or logs. The upload can still be used for a real ingest afterwards.' } },
      ] },
      { p: { id: 'clashes berisi peringatan kalau akun yang sama sudah punya postingan dalam 30 menit, beserta suggestion, jam kosong terdekat. Jadwal tetap dibuat, ubah jamnya lewat accounts atau schedule kalau perlu.', en: 'clashes warns when the same account already has a post within 30 minutes, with suggestion as the nearest free time. The schedule is still created, change the time through accounts or schedule if needed.' } },
      { code: `{
  "content_id": "01J...",
  "duplicate": false,
  "targets": [
    { "id": "01J...", "platform": "youtube", "channel": "@ohkokbisa", "scheduled_at": "2026-11-13T00:00:00.000Z", "status": "scheduled" }
  ],
  "skipped": [{ "platform": "facebook", "reasons": ["duration_too_long"] }],
  "clashes": [
    {
      "channel": "@ohkokbisa", "scheduled_at": "2026-11-13T00:00:00.000Z",
      "near": [{ "content_id": "01J...", "title": "Kenapa es batu bening?", "brand": "Oh Kok Bisa", "scheduled_at": "2026-11-13T00:10:00.000Z" }],
      "suggestion": "2026-11-13T00:40:00.000Z"
    }
  ]
}` },
    ],
  },
  {
    id: 'error',
    group: 'more', icon: 'lucide:circle-alert',
    title: { id: 'Kode error', en: 'Error codes' },
    blocks: [
      { p: { id: 'Error dibalas dengan status HTTP dan badan berikut. data.code berisi kodenya, data.fields berisi kode per isian kalau ada. Kode yang paling sering muncul ada di bawahnya.', en: 'Errors come back with an HTTP status and the body below. data.code holds the code, and data.fields holds a code per input when there is one. The most common codes are listed after it.' } },
      { code: `{
  "statusCode": 422,
  "message": "invalid_input",
  "data": { "code": "invalid_input", "fields": { "publish_date": "date_in_past" } }
}` },
      { list: [
        { id: '401 invalid_api_key, key salah atau sudah dicabut.', en: '401 invalid_api_key, the key is wrong or revoked.' },
        { id: '403 brand_not_allowed, key dibatasi ke brand lain.', en: '403 brand_not_allowed, the key is limited to another brand.' },
        { id: '404 brand_not_found, slug brand tidak ada.', en: '404 brand_not_found, the brand slug does not exist.' },
        { id: '409 storage_not_configured atau storage_not_verified, penyimpanan belum diatur atau belum lolos tes.', en: '409 storage_not_configured or storage_not_verified, storage is not set up or has not passed its test.' },
        { id: '422 invalid_input, dengan fields per isian, misalnya publish_date date_in_past, title required, upload_id upload_not_ready.', en: '422 invalid_input, with fields per input, for example publish_date date_in_past, title required, upload_id upload_not_ready.' },
        { id: '422 no_platform_accepts, video tidak lolos cek di semua akun brand.', en: '422 no_platform_accepts, the video failed the checks for every account in the brand.' },
      ] },
    ],
  },
  {
    id: 'webhook',
    group: 'more', icon: 'lucide:webhook',
    title: { id: 'Webhook keluar', en: 'Outgoing webhooks' },
    blocks: [
      { p: { id: 'Posmed mengirim POST JSON ke URL milikmu saat postingan tayang (target.published), gagal (target.failed), atau menunggu diselesaikan di aplikasi TikTok (target.awaiting_manual). Tambahkan webhook di Pengaturan › Webhook, secret untuk memeriksa tanda tangan hanya tampil sekali di sana.', en: 'Posmed sends a JSON POST to your URL when a post is published (target.published), fails (target.failed), or waits to be finished in the TikTok app (target.awaiting_manual). Add a webhook in Settings › Webhooks, where the signing secret is shown once.' } },
      { code: `{
  "version": 1,
  "id": "01JC8Z3K7Q9X2M4N6P8R0T2V4W",
  "event": "target.published",
  "created_at": "2026-11-12T00:00:04.000Z",
  "data": {
    "target_id": "01JC8Z2F5H7K9M1P3R5T7V9X1Z",
    "content_id": "01JC8YZ4D6G8J0L2N4Q6S8U0W2",
    "brand": "ohkokbisa",
    "title": "Kenapa es batu bening?",
    "platform": "youtube",
    "account": "@ohkokbisa",
    "status": "published",
    "external_post_id": "abc123",
    "post_url": "https://youtube.com/shorts/abc123"
  }
}` },
      { p: { id: 'Jawab dengan status 2xx dalam 10 detik. Selain itu kiriman dicoba lagi setelah 1 menit, 10 menit, dan 1 jam, dengan id yang sama, jadi abaikan id yang sudah pernah diproses. Header X-Posmed-Signature berisi t=<detik unix>,v1=<HMAC SHA-256 dari "<t>.<isi mentah>"> dengan secret webhook. Periksa tanda tangan dan tolak waktu yang lebih tua dari 5 menit.', en: 'Answer with a 2xx status within 10 seconds. Otherwise the delivery is retried after 1 minute, 10 minutes, and 1 hour with the same id, so ignore ids you already processed. The X-Posmed-Signature header holds t=<unix seconds>,v1=<HMAC SHA-256 of "<t>.<raw body>"> with the webhook secret. Check the signature and reject timestamps older than 5 minutes.' } },
      { samples: [
        { lang: 'node', code: `import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'

const secret = process.env.POSMED_WEBHOOK_SECRET // whsec_…

createServer((req, res) => {
  let body = ''
  req.on('data', c => body += c)
  req.on('end', () => {
    const [, t, v1] = /^t=(\\d+),v1=([0-9a-f]+)$/.exec(req.headers['x-posmed-signature'] ?? '') ?? []
    const expected = createHmac('sha256', secret).update(\`\${t}.\${body}\`).digest('hex')
    const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300
    if (!v1 || !fresh || !timingSafeEqual(Buffer.from(v1), Buffer.from(expected))) return res.writeHead(401).end()
    const event = JSON.parse(body)
    if (event.event === 'target.published') console.log(event.data.title, event.data.post_url)
    res.writeHead(204).end()
  })
}).listen(8080)` },
        { lang: 'php', code: `<?php
$secret = getenv('POSMED_WEBHOOK_SECRET'); // whsec_…
$body = file_get_contents('php://input');
preg_match('/^t=(\\d+),v1=([0-9a-f]+)$/', $_SERVER['HTTP_X_POSMED_SIGNATURE'] ?? '', $m);
$expected = hash_hmac('sha256', ($m[1] ?? '') . '.' . $body, $secret);
if (!$m || abs(time() - (int) $m[1]) > 300 || !hash_equals($expected, $m[2])) {
    http_response_code(401);
    exit;
}
$event = json_decode($body, true);
if ($event['event'] === 'target.published') {
    error_log($event['data']['title'] . ' ' . $event['data']['post_url']);
}
http_response_code(204);` },
        { lang: 'python', code: `import hashlib, hmac, json, os, re, time
from http.server import BaseHTTPRequestHandler, HTTPServer

SECRET = os.environ['POSMED_WEBHOOK_SECRET'].encode()  # whsec_…

class Hook(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        m = re.match(r'^t=(\\d+),v1=([0-9a-f]+)$', self.headers.get('X-Posmed-Signature', ''))
        expected = hmac.new(SECRET, m.group(1).encode() + b'.' + body, hashlib.sha256).hexdigest() if m else ''
        if not m or abs(time.time() - int(m.group(1))) > 300 or not hmac.compare_digest(expected, m.group(2)):
            self.send_response(401); self.end_headers(); return
        event = json.loads(body)
        if event['event'] == 'target.published':
            print(event['data']['title'], event['data']['post_url'])
        self.send_response(204); self.end_headers()

HTTPServer(('', 8080), Hook).serve_forever()` },
      ] },
    ],
  },
  {
    id: 'kalender',
    group: 'more', icon: 'lucide:calendar',
    title: { id: 'Langganan kalender', en: 'Calendar subscription' },
    blocks: [
      { p: { id: 'Jadwal bisa dilihat di Google Calendar, kalender HP, atau Outlook lewat feed iCal. Buat feed di Pengaturan › Notifikasi, untuk semua brand atau satu brand, lalu tambahkan alamatnya sebagai kalender dari URL. Setiap anggota tim bisa membuat feed sendiri dan mencabutnya kapan saja.', en: 'See the schedule in Google Calendar, a phone calendar, or Outlook through an iCal feed. Create a feed in Settings › Notifications, for all brands or one brand, then add its address as a calendar from URL. Every team member can create their own feed and revoke it at any time.' } },
    ],
  },
  {
    id: 'cli',
    group: 'more', icon: 'lucide:terminal',
    title: { id: 'CLI posmed', en: 'posmed CLI' },
    blocks: [
      { p: { id: 'Untuk terminal, cron, atau CI tanpa menulis kode. CLI memanggil API yang sama, dan menjalankan ulang ingest untuk file, brand, dan tanggal yang sama tidak membuat duplikat.', en: 'For a terminal, cron, or CI without writing code. The CLI calls the same API, and running ingest again for the same file, brand, and date does not create a duplicate.' } },
      { code: `npx posmed login
npx posmed validate es-batu-bening.mp4
npx posmed ingest es-batu-bening.mp4 --brand ohkokbisa --date 2026-11-12 \\
  --title "Kenapa es batu bening?" --text "Jawabannya ada di cara membekukannya."
npx posmed status` },
      { p: { id: 'Di CI, isi env POSMED_URL={ORIGIN} dan POSMED_API_KEY dari secret, lalu tambahkan --json supaya hasilnya bisa dibaca script. Daftar perintah lengkap: npx posmed --help.', en: 'In CI, set POSMED_URL={ORIGIN} and POSMED_API_KEY from a secret, and add --json so scripts can read the result. Full command list: npx posmed --help.' } },
    ],
  },
  {
    id: 'mcp',
    group: 'more', icon: 'lucide:bot',
    title: { id: 'MCP untuk agen AI', en: 'MCP for AI agents' },
    blocks: [
      { p: { id: 'Claude Code, Cursor, Claude Desktop, dan agen lain bisa melihat jadwal, membuat postingan, mengubah jam, dan membatalkan lewat MCP. Setiap klien butuh dua hal yang sama: alamat {ORIGIN}/mcp dan header Authorization: Bearer berisi API key. Buat key khusus agen, dan batasi ke satu brand kalau agen hanya mengurus satu brand.', en: 'Claude Code, Cursor, Claude Desktop, and other agents can read the schedule, create posts, change times, and cancel through MCP. Every client needs the same two things: the address {ORIGIN}/mcp and an Authorization: Bearer header with an API key. Create a key just for the agent, and limit it to one brand when the agent handles only one brand.' } },
      { tabs: [
        { label: 'Claude Code', code: `claude mcp add --transport http posmed {ORIGIN}/mcp \\
  --header "Authorization: Bearer pm_…"` },
        { label: 'Cursor', code: `// ~/.cursor/mcp.json
{
  "mcpServers": {
    "posmed": {
      "url": "{ORIGIN}/mcp",
      "headers": { "Authorization": "Bearer pm_…" }
    }
  }
}` },
        { label: 'Claude Desktop', code: `// claude_desktop_config.json, lewat jembatan mcp-remote
{
  "mcpServers": {
    "posmed": {
      "command": "npx",
      "args": ["mcp-remote", "{ORIGIN}/mcp", "--header", "Authorization: Bearer pm_…"]
    }
  }
}` },
      ] },
      { p: { id: 'Claude Desktop belum bisa memakai header API key di custom connector, jadi dipasang lewat mcp-remote seperti di atas (butuh Node.js). Klien lain yang mendukung transport HTTP (Streamable HTTP) cukup diisi alamat dan header yang sama.', en: 'Claude Desktop cannot send an API key header from a custom connector yet, so it goes through mcp-remote as above (needs Node.js). Other clients that support the HTTP (Streamable HTTP) transport need the same address and header.' } },
      { p: { id: 'Tool yang tersedia: list_brands, list_accounts, get_upload_url, complete_upload, create_post, list_schedule, get_post_status, reschedule, dan cancel_post. Agen diarahkan mencoba create_post dengan dry_run lebih dulu dan meminta konfirmasi sebelum membuat postingan sungguhan. Login OAuth untuk connector Claude.ai dan ChatGPT menyusul.', en: 'Tools: list_brands, list_accounts, get_upload_url, complete_upload, create_post, list_schedule, get_post_status, reschedule, and cancel_post. Agents are told to try create_post with dry_run first and to ask for confirmation before creating real posts. OAuth sign-in for Claude.ai and ChatGPT connectors comes later.' } },
    ],
  },
  {
    id: 'batasan',
    group: 'more', icon: 'lucide:info',
    title: { id: 'Batasan penting', en: 'Important limits' },
    blocks: [
      { list: [
        { id: 'Video MP4 vertikal. Platform yang batas durasi atau ukurannya terlewati dilewati, dan disebut di skipped.', en: 'Vertical MP4 video. Platforms whose duration or size limits are exceeded are skipped and listed in skipped.' },
        { id: 'Tanggal tayang paling jauh sesuai batas jadwal paket (CE bawaan 365 hari).', en: 'The publish date can be at most the plan\'s scheduling limit ahead (365 days by default on CE).' },
        { id: 'TikTok Direct Post mewajibkan privasi dipilih manual. Tanpa tiktok.privacy, target TikTok masuk draft.', en: 'TikTok Direct Post requires privacy to be chosen manually. Without tiktok.privacy, TikTok targets become drafts.' },
        { id: 'Jatah upload YouTube dihitung per project Google, bawaan 100 video per hari, reset tengah malam waktu Pasifik.', en: 'YouTube uploads are counted per Google project, 100 videos per day by default, resetting at midnight Pacific time.' },
      ] },
    ],
  },
  {
    id: 'bantuan',
    group: 'more', icon: 'lucide:life-buoy',
    title: { id: 'Butuh bantuan?', en: 'Need help?' },
    blocks: [
      { p: { id: 'Panduan memasang, batas dan review tiap platform, serta update dan backup ada di github.com/posmedhq/posmed/tree/main/guide.', en: 'Guides for installing, per-platform limits and reviews, and updating and backups are at github.com/posmedhq/posmed/tree/main/guide.' } },
      { p: { id: 'Setiap request API tercatat di Riwayat sistem. Kalau postingan gagal, buka detail video, klik Detail di baris akunnya, lalu Salin detail. Sertakan teks itu saat melaporkan masalah di issue GitHub Posmed.', en: 'Every API request is recorded in System history. When a post fails, open the video, click Details on its account row, then Copy details. Include that text when reporting an issue on Posmed\'s GitHub.' } },
    ],
  },
]
