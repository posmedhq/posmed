// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { expect, test, type Page } from '@playwright/test'
import { Secret, TOTP } from 'otpauth'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'

// One ordered flow starting from a fresh install: setup and onboarding, sign in and out, sessions, invites, storage,
// brands, uploading and scheduling a video, API, Fase 6 features (brand pause, clashes, photos, dry run), 2FA last.
test.describe.configure({ mode: 'serial' })

const OWNER = { name: 'Budi Santoso', email: 'budi@contoh.id', password: 'kopi susu pagi' }
const MEMBER = { name: 'Sari Wulandari', email: 'sari@contoh.id', password: 'teh manis sore' }

// Sign in and wait until we have actually left the login page, so the session cookie is set.
async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

// Creates an API key from the "Buat key" modal on Pengaturan › API key and returns the full key shown once.
async function createApiKey(page: Page, name: string) {
  await page.getByRole('button', { name: 'Buat key' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nama key').fill(name)
  await dialog.getByRole('button', { name: 'Buat key' }).click()
  const key = await dialog.getByLabel('API key baru').inputValue()
  await dialog.getByRole('button', { name: 'Selesai' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return key
}

async function openAccountMenu(page: Page) {
  await page.getByRole('button', { name: 'Menu akun' }).click()
}

test('instalasi baru diarahkan ke setup, password umum ditolak, lalu akun pemilik dibuat', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/setup$/)
  await page.getByLabel('Nama kamu').fill(OWNER.name)
  await page.getByLabel('Email').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill('password1')
  await page.getByRole('button', { name: 'Buat akun dan masuk' }).click()
  await expect(page.getByText('Password ini terlalu umum').first()).toBeVisible()

  await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
  await page.getByRole('button', { name: 'Buat akun dan masuk' }).click()
  // A new owner is sent to Setup awal (onboarding).
  await expect(page).toHaveURL(/\/start$/)
  await expect(page.getByRole('heading', { name: 'Setup awal' })).toBeVisible()

  await page.goto('/setup')
  await expect(page).toHaveURL(/\/$/)
})

test('keluar lewat menu akun, password salah ditolak, lalu masuk lagi', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await openAccountMenu(page)
  await page.getByRole('menuitem', { name: 'Keluar' }).click()
  await expect(page).toHaveURL(/\/login$/)

  await page.goto('/settings')
  await expect(page).toHaveURL(/\/login\?next=/)
  await page.getByLabel('Email').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill('salah sekali')
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page.getByText('Email atau password salah.')).toBeVisible()

  await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  // Pengaturan from the sidebar opens the team settings, personal pages live in the account menu.
  await expect(page).toHaveURL(/\/settings\/team$/)
  await expect(page.getByRole('heading', { name: 'Pengaturan', level: 1 })).toBeVisible()
  await openAccountMenu(page)
  await expect(page.getByRole('menuitem', { name: 'Pengaturan' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Profil' }).click()
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByRole('heading', { name: 'Profil', level: 1 })).toBeVisible()
  const profileNav = page.getByRole('navigation', { name: 'Bagian profil' })
  for (const name of ['Data diri', 'Password', 'Verifikasi dua langkah', 'Sesi aktif']) await expect(profileNav.getByRole('link', { name })).toBeVisible()
  // The old address still works.
  await page.goto('/settings/security')
  await expect(page).toHaveURL(/\/profile\/password$/)
})

test('keluarkan sesi lain dari halaman Keamanan', async ({ browser }) => {
  const a = await browser.newContext()
  const b = await browser.newContext()
  const pageA = await a.newPage()
  const pageB = await b.newPage()
  await login(pageA, OWNER.email, OWNER.password)
  await login(pageB, OWNER.email, OWNER.password)

  await pageA.goto('/profile/sessions')
  await pageA.getByRole('button', { name: 'Keluarkan sesi lain' }).click()
  await expect(pageA.getByText(/sesi lain dikeluarkan/)).toBeVisible()

  await pageB.goto('/settings')
  await expect(pageB).toHaveURL(/\/login/)
  await a.close()
  await b.close()
})

test('pemilik mengundang anggota lewat link, anggota membuat akun dan bergabung', async ({ browser, page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/team')
  await page.getByRole('button', { name: 'Undang anggota' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email').fill(MEMBER.email)
  await dialog.getByRole('button', { name: 'Buat link undangan' }).click()
  const link = await dialog.getByLabel('Link undangan').inputValue()
  // The link only lives in the modal, it's gone once the modal closes.
  await dialog.getByRole('button', { name: 'Selesai' }).click()
  await expect(page.getByLabel('Link undangan')).toHaveCount(0)
  expect(link).toMatch(/\/invite\/[\w-]+$/)

  const guest = await browser.newContext()
  const invited = await guest.newPage()
  await invited.goto(link)
  await expect(invited.getByRole('heading', { name: `Gabung ke tim ${OWNER.name}` })).toBeVisible()
  await invited.getByLabel('Nama kamu').fill(MEMBER.name)
  await invited.getByLabel('Password', { exact: true }).fill(MEMBER.password)
  await invited.getByRole('button', { name: 'Buat akun dan gabung' }).click()
  await expect(invited.getByRole('heading', { name: 'Beranda' })).toBeVisible()

  await invited.goto(link)
  await expect(invited.getByText('Undangan ini sudah dipakai.')).toBeVisible()
  await guest.close()

  await page.reload()
  await expect(page.getByText(MEMBER.email)).toBeVisible()
})

test('bahasa pilihan akun dipakai di perangkat lain setelah masuk', async ({ browser, page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/profile')
  await page.getByRole('combobox', { name: 'Bahasa', exact: true }).selectOption('en')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible()

  const other = await browser.newContext({ locale: 'id-ID' })
  const second = await other.newPage()
  await login(second, OWNER.email, OWNER.password)
  await expect(second.getByRole('heading', { name: 'Home' })).toBeVisible()
  await other.close()

  // Switch back to Indonesian so the following tests see Indonesian labels.
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('id')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Profil', exact: true })).toBeVisible()
})

test('pengaturan penyimpanan disk server lolos tes tulis-baca', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/storage')
  await expect(page.getByText('Penyimpanan belum diatur.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Tempat penyimpanan' }).selectOption('local')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByText('Belum dites')).toBeVisible()
  await page.getByRole('button', { name: 'Tes tulis-baca' }).click()
  await expect(page.getByText('Siap dipakai')).toBeVisible()
  for (const step of ['Tulis', 'Baca', 'Hapus']) await expect(page.getByRole('status').getByText(step)).toBeVisible()
})

test('coba unggah video ke disk server, hasil cek per platform tampil lalu file uji dihapus', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/storage')
  await page.locator('input[type=file]').setInputFiles('test/fixtures/media/tegak-2s.mp4')
  await expect(page.getByText('File uji sudah dihapus dari penyimpanan.')).toBeVisible()
  await expect(page.getByText('180×320')).toBeVisible()
  await expect(page.getByText('kurang dari 3 detik')).toBeVisible()
  await expect(page.getByText('Lolos').first()).toBeVisible()
})

test('pengaturan platform menampilkan redirect URI, akun sosmed meminta app Google, callback tanpa state ditolak', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/accounts')
  await expect(page.getByText('Isi app Google dulu sebelum menghubungkan YouTube.')).toBeVisible()
  await expect(page.getByText('Belum ada akun sosmed')).toBeVisible()
  await page.getByRole('link', { name: 'Buka Pengaturan › Platform' }).click()
  await expect(page.getByRole('textbox', { name: 'Redirect URI' })).toHaveValue('http://127.0.0.1:3200/api/oauth/callback')
  // The server rejects an empty secret before contacting Google, so no internet is needed here.
  const google = page.locator('details', { hasText: 'YouTube Shorts' })
  await google.getByLabel('Client ID').fill('123-abc.apps.googleusercontent.com')
  await google.getByRole('button', { name: 'Simpan dan tes' }).click()
  await expect(google.getByText('Wajib diisi.')).toBeVisible()

  await page.goto('/api/oauth/callback?state=palsu&code=x')
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(page.getByText('Waktu menghubungkan habis atau link sudah dipakai. Coba lagi.')).toBeVisible()
})

test('brand dibuat dari akun sosmed, jam default diubah, tampil di Akun sosmed, lalu dihapus', async ({ page }) => {
  // Connecting a real account needs a Google login, so a sample YouTube channel is inserted straight into the e2e db.
  const db = createClient({ url: 'file:.data/e2e.db' })
  const ws = await db.execute('SELECT id FROM workspaces ORDER BY created_at LIMIT 1')
  const now = Date.now()
  await db.execute({ sql: 'INSERT INTO channels (id, workspace_id, platform, external_id, handle, display_name, status, created_at, updated_at) VALUES (\'ch-e2e\', ?, \'youtube\', \'UC-e2e\', \'@jitilabs\', \'JITI Labs\', \'active\', ?, ?)', args: [String(ws.rows[0]!.id), now, now] })
  db.close()

  await login(page, OWNER.email, OWNER.password)
  await page.goto('/brand')
  await expect(page.getByText('Belum ada brand')).toBeVisible()
  await page.getByRole('button', { name: 'Brand baru' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nama brand').fill('JITI Labs Shorts')
  await dialog.locator('input[type=file]').setInputFiles('test/fixtures/media/logo.png')
  await expect(dialog.getByRole('img', { name: 'JITI Labs Shorts' })).toBeVisible()
  await expect(dialog.getByRole('checkbox', { name: 'JITI Labs' })).toBeChecked()
  await expect(dialog.getByLabel('Jam tayang JITI Labs')).toHaveValue('07:00')
  await dialog.getByRole('button', { name: 'Simpan brand' }).click()

  await expect(page).toHaveURL(/\/brand\/[0-9A-Z]+$/)
  await expect(page.getByRole('heading', { name: 'JITI Labs Shorts' })).toBeVisible()
  // The logo is stored and served as a WebP or PNG image from /api/images. Wait for the dialog to finish closing,
  // because the logo preview in the dialog is still there during the animation.
  await expect(page.getByRole('dialog')).toBeHidden()
  const logo = page.getByRole('img', { name: 'JITI Labs Shorts' })
  await expect(logo).toBeVisible()
  const logoRes = await page.request.get(String(await logo.getAttribute('src')))
  expect(logoRes.headers()['content-type']).toMatch(/^image\/(webp|png)$/)
  await expect(page.getByText('jitilabsshorts')).toBeVisible()
  // Adding an account to a brand opens the Edit brand form instead of navigating away.
  await page.getByRole('button', { name: '+ Tambah akun ke brand' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit brand' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click()
  await page.getByRole('button', { name: /JITI Labs/ }).click()
  await page.getByLabel('Jam default di brand ini').fill('08:30')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByText('Jam default disimpan')).toBeVisible()
  await expect(page.getByRole('button', { name: /@jitilabs · 08:30/ })).toBeVisible()

  await page.goto('/accounts')
  await expect(page.getByRole('link', { name: 'JITI Labs Shorts' })).toBeVisible()

  await page.getByRole('link', { name: 'JITI Labs Shorts' }).click()
  await page.getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Hapus' }).click()
  await expect(page).toHaveURL(/\/brand$/)
  await expect(page.getByText('Belum ada brand')).toBeVisible()

  // The profile photo is changed from Profil and shows up in the navbar right away.
  await page.goto('/profile')
  await page.locator('input[type=file]').setInputFiles('test/fixtures/media/logo.png')
  await expect(page.getByText('Foto disimpan')).toBeVisible({ timeout: 30_000 })
  const navAvatar = page.getByRole('button', { name: 'Menu akun' }).getByRole('img')
  await expect(navAvatar).toHaveAttribute('src', /^\/api\/images\//)
  await page.getByRole('button', { name: 'Hapus', exact: true }).click()
  await expect(page.getByText('Foto dihapus')).toBeVisible()
  // Without a photo it falls back to the default Posmed avatar.
  await expect(navAvatar).toHaveAttribute('src', '/avatar-default.svg')

  // Status sistem shows the components and the app version.
  await page.goto('/status')
  await expect(page.getByRole('heading', { name: 'Status sistem' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Penjadwal (cron)', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Email', exact: true })).toBeVisible()
  await expect(page.getByText(/^Posmed \d+\.\d+\.\d+ · CE$/)).toBeVisible()
})

test('buat video: unggah, jadwalkan ke akun brand, ubah jam, tampil di daftar, lalu batalkan', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  // The brand with the sample channel from the earlier brand test.
  await page.goto('/brand')
  await page.getByRole('button', { name: 'Brand baru' }).first().click()
  await page.getByRole('dialog').getByLabel('Nama brand').fill('Uji Jadwal')
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan brand' }).click()
  await expect(page.getByRole('heading', { name: 'Uji Jadwal' })).toBeVisible()

  await page.goto('/video/new')
  await page.locator('input[type=file][accept="video/mp4"]').setInputFiles('test/fixtures/media/tegak-2s.mp4')
  // The check mark on the video box means the video passed the checks for every account in the brand.
  await expect(page.getByLabel('Lolos cek 1 akun')).toBeVisible()
  // The cover is downscaled in the browser, then uploaded through the server.
  await page.locator('input[type=file][accept^="image/"]').setInputFiles('test/fixtures/media/cover-720x1280.png')
  // Once there is a video, the cover shows as the video poster, with a button to remove it.
  await expect(page.getByRole('button', { name: 'Hapus cover' })).toBeVisible()
  // Tomorrow in the brand's time zone, so the time is always in the future.
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 86_400_000))
  await page.getByLabel('Tanggal tayang').fill(tomorrow)
  await page.getByRole('textbox', { name: /^Judul/ }).fill('Kenapa es batu bening?')
  await page.getByLabel('Caption', { exact: true }).fill('Uji jadwal dari e2e')
  await page.getByRole('button', { name: 'Jadwalkan' }).click()

  await expect(page).toHaveURL(/\/video\/[0-9A-Z]+$/)
  await expect(page.getByRole('heading', { name: 'Kenapa es batu bening?' })).toBeVisible()
  const contentId = page.url().split('/').pop()!
  const db = createClient({ url: 'file:.data/e2e.db' })
  const saved = await db.execute({ sql: 'SELECT cover_path FROM contents WHERE id = ?', args: [contentId] })
  db.close()
  expect(String(saved.rows[0]!.cover_path)).toMatch(/^w\/[0-9A-Z]+\/c\/[0-9A-Z]+\.jpg$/)
  await expect(page.getByText('Terjadwal')).toBeVisible()
  await page.getByRole('button', { name: 'Ubah jam' }).click()
  await page.getByLabel('Jam', { exact: true }).fill('10:30')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByText('Jam tayang diubah')).toBeVisible()
  await expect(page.getByText(/10\.30|10:30/).first()).toBeVisible()
  await expect(page.getByText(/Jadwal diubah ke/)).toBeVisible()

  // The month calendar shows the card. If tomorrow is already next month, switch months first.
  await page.goto('/schedule')
  await expect(page.getByRole('tab', { name: 'Bulan' })).toHaveAttribute('aria-selected', 'true')
  const card = page.getByRole('link', { name: 'Kenapa es batu bening?' })
  if (!await card.isVisible()) await page.getByRole('button', { name: 'Bulan berikutnya' }).click()
  await expect(card).toBeVisible()
  // Move to the day after tomorrow. The time stays 10.30.
  const dayAfter = new Date(Date.now() + 2 * 86_400_000)
  const label = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short' }).format(dayAfter)
  const cell = page.getByRole('region', { name: label })
  if (await cell.isVisible()) {
    await card.dragTo(cell)
    await expect(page.getByText(/Digeser dari/)).toBeVisible()
    await expect(cell.getByRole('link', { name: 'Kenapa es batu bening?' })).toBeVisible()
  }

  await page.goto('/video')
  await expect(page.getByText('Kenapa es batu bening?')).toBeVisible()
  await expect(page.getByText('10:30').first()).toBeVisible()
  await page.getByText('Kenapa es batu bening?').click()
  await page.getByRole('button', { name: 'Batalkan' }).click()
  await expect(page.getByText('Jadwal dibatalkan')).toBeVisible()
  await expect(page.getByText('Dibatalkan').first()).toBeVisible()
})

test('API key: unggah video lewat API, ingest, ingest ulang tanpa duplikat, lalu key dicabut', async ({ page, request }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/api')
  const key = await createApiKey(page, 'Server cron')
  expect(key).toMatch(/^pm_[\w-]{40,}$/)
  const auth = { authorization: `Bearer ${key}` }

  const video = readFileSync('test/fixtures/media/tegak-2s.mp4')
  const plan = await (await request.post('/api/v1/uploads', { headers: auth, data: { filename: 'api.mp4', size: video.length, content_type: 'video/mp4' } })).json()
  expect(plan.url).toContain('/api/v1/uploads/')
  expect((await request.put(plan.url, { headers: { ...auth, 'content-type': 'video/mp4' }, data: video })).ok()).toBe(true)
  const done = await (await request.post(`/api/v1/uploads/${plan.id}/complete`, { headers: auth })).json()
  expect(done.upload.status).toBe('ready')

  const brands = await (await request.get('/api/v1/brands', { headers: auth })).json()
  const slug = brands.brands[0].slug
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 86_400_000))
  const body = { brand: slug, upload_id: plan.id, idempotency_key: 'e2e-ingest-1', publish_date: tomorrow, title: 'Dari API', text: 'Uji ingest', schedule: { youtube: '09:15' } }
  const first = await request.post('/api/v1/ingest', { headers: auth, data: body })
  expect(first.status()).toBe(201)
  const created = await first.json()
  expect(created.targets).toEqual([expect.objectContaining({ platform: 'youtube', status: 'scheduled' })])
  const again = await request.post('/api/v1/ingest', { headers: auth, data: body })
  expect(again.status()).toBe(200)
  expect(await again.json()).toMatchObject({ content_id: created.content_id, duplicate: true })

  await page.goto('/video')
  await expect(page.getByText('Dari API')).toHaveCount(1)

  // A video that comes in through the API shows up in the bell only once, a repeated ingest adds no notification.
  const bell = page.getByRole('button', { name: /Notifikasi, 1 belum dibaca/ })
  await expect(bell).toBeVisible()
  await bell.click()
  const panel = page.getByRole('dialog', { name: 'Notifikasi' })
  await expect(panel.getByText('Video masuk lewat API')).toHaveCount(1)
  await panel.getByRole('button', { name: 'Tandai semua dibaca' }).click()
  await expect(page.getByRole('button', { name: 'Notifikasi', exact: true })).toBeVisible()
  await page.goto('/notifications')
  await expect(page.getByRole('heading', { name: 'Notifikasi', level: 1 })).toBeVisible()
  await expect(page.getByText(/^Dari API · .+ · 1 jadwal$/)).toBeVisible()

  // The system log records the first ingest and the repeated one.
  await page.goto('/history')
  await expect(page.getByText(/Ingest diterima, 1 jadwal dibuat · Dari API · key Server cron/)).toBeVisible()
  await expect(page.getByText(/Ingest ulang dengan idempotency_key e2e-ingest-1/)).toBeVisible()

  expect((await request.get('/api/v1/brands', { headers: { authorization: 'Bearer pm_salah' } })).status()).toBe(401)
  await page.goto('/settings/api')
  await page.getByRole('button', { name: 'Cabut' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cabut' }).click()
  await expect(page.getByText('Key Server cron dicabut')).toBeVisible()
  expect((await request.get('/api/v1/brands', { headers: auth })).status()).toBe(401)
})

// The Fase 6 tests reuse data from earlier tests: brand Uji Jadwal with @jitilabs, and video Dari API tomorrow 09.15.
// They run before the 2FA test, because once 2FA is on, signing in needs a code.
const tomorrowJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 86_400_000))

test('jeda brand: video ditahan, Beranda mengingatkan, lalu dilanjutkan tanpa menggeser jadwal', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/brand')
  await page.getByRole('link', { name: /Uji Jadwal/ }).click()
  await page.getByRole('button', { name: 'Jeda', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/video terjadwal akan ditahan/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Jeda', exact: true }).click()
  await expect(page.getByText(/Brand ini dijeda sejak/)).toBeVisible()

  await page.goto('/brand')
  await expect(page.getByText('Dijeda', { exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.getByText('Uji Jadwal sedang dijeda.')).toBeVisible()

  await page.getByText('Uji Jadwal sedang dijeda.').click()
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('Tidak ada jadwal yang terlewat selama jeda, semua jadwal tetap.')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Lanjutkan', exact: true }).click()
  await expect(page.getByText('Brand dilanjutkan, jadwal tetap')).toBeVisible()
  await expect(page.getByText(/Brand ini dijeda sejak/)).toBeHidden()
})

test('composer memperingatkan bentrok 30 menit di akun yang sama dan menawarkan jam kosong', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/video/new')
  await page.getByRole('combobox', { name: 'Brand' }).selectOption({ label: 'Uji Jadwal (YouTube)' })
  await page.locator('input[type=file][accept="video/mp4"]').setInputFiles('test/fixtures/media/tegak-2s.mp4')
  await expect(page.getByLabel('Lolos cek 1 akun')).toBeVisible()
  await page.getByLabel('Tanggal tayang').fill(tomorrowJakarta())
  await page.getByLabel('Jam tayang JITI Labs').fill('09:20')
  await expect(page.getByText('Dekat dengan "Dari API" (Uji Jadwal) pukul 09:15')).toBeVisible()
  await page.getByRole('button', { name: 'Pakai 09:45' }).click()
  await expect(page.getByLabel('Jam tayang JITI Labs')).toHaveValue('09:45')
  await expect(page.getByText(/Dekat dengan/)).toBeHidden()
})

test('postingan foto: dua foto jadi carousel draft ke Facebook, YouTube dilewati', async ({ page }) => {
  // A sample Facebook account is inserted into the database and linked to brand Uji Jadwal.
  const db = createClient({ url: 'file:.data/e2e.db' })
  const ws = String((await db.execute('SELECT id FROM workspaces ORDER BY created_at LIMIT 1')).rows[0]!.id)
  const brand = String((await db.execute('SELECT id FROM brands WHERE name = \'Uji Jadwal\'')).rows[0]!.id)
  const now = Date.now()
  await db.execute({ sql: 'INSERT INTO channels (id, workspace_id, platform, external_id, handle, display_name, status, created_at, updated_at) VALUES (\'ch-e2e-fb\', ?, \'facebook\', \'page-e2e\', null, \'Oh Kok Bisa\', \'active\', ?, ?)', args: [ws, now, now] })
  await db.execute({ sql: 'INSERT INTO brand_channels (brand_id, channel_id, default_time, position, created_at) VALUES (?, \'ch-e2e-fb\', \'12:00\', 1, ?)', args: [brand, now] })

  await login(page, OWNER.email, OWNER.password)
  await page.goto('/video/new')
  await page.getByRole('combobox', { name: 'Brand' }).selectOption({ label: 'Uji Jadwal (YouTube, Facebook)' })
  await page.getByRole('button', { name: 'Foto', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Unggah foto' })).toBeVisible()
  // Photos are drawn in the browser on a canvas, one 4:5 and one 9:16.
  await page.evaluate(async () => {
    const make = (w: number, h: number, color: string) => new Promise<File>((resolve) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = color
      ctx.fillRect(0, 0, w, h)
      c.toBlob(b => resolve(new File([b!], 'foto.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9)
    })
    const dt = new DataTransfer()
    dt.items.add(await make(1080, 1350, '#e8b44c'))
    dt.items.add(await make(1080, 1920, '#3d8fd6'))
    const input = document.querySelector<HTMLInputElement>('input[type=file][multiple]')!
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const strip = page.getByRole('list', { name: 'Foto di postingan ini' })
  await expect(strip.getByRole('button', { name: 'Foto 2', exact: true })).toBeVisible()
  // The first photo becomes the cover, the 9:16 one gets a ratio label because it is outside Instagram's limits.
  await expect(strip.getByText('Sampul', { exact: true })).toBeVisible()
  await expect(page.getByText('belum mendukung foto')).toBeVisible()
  await page.getByLabel('Tanggal tayang').fill(tomorrowJakarta())
  await page.getByLabel('Caption', { exact: true }).fill('4 fakta es batu yang jarang orang tahu')
  await page.getByRole('button', { name: 'Simpan draft' }).click()

  // Saving uploads both photos and builds the thumbnail first, which takes a while on a CI runner.
  await expect(page).toHaveURL(/\/video\/[0-9A-Z]+$/, { timeout: 30_000 })
  const contentId = page.url().split('/').pop()!
  const saved = await db.execute({ sql: 'SELECT kind, media_json, thumb_path FROM contents WHERE id = ?', args: [contentId] })
  const targets = await db.execute({ sql: 'SELECT platform, format, status FROM targets WHERE content_id = ?', args: [contentId] })
  db.close()
  expect(saved.rows[0]).toMatchObject({ kind: 'carousel' })
  expect(JSON.parse(String(saved.rows[0]!.media_json))).toHaveLength(2)
  expect(String(saved.rows[0]!.thumb_path)).toMatch(/\/t\/[0-9A-Z]+\.jpg$/)
  expect(targets.rows.map(r => [r.platform, r.format, r.status])).toEqual([['facebook', 'feed', 'draft']])

  // The video list shows the photo post's thumbnail.
  await page.goto('/video')
  const row = page.getByRole('link', { name: /4 fakta es batu/ })
  await expect(row.locator('img').first()).toHaveAttribute('src', /\/api\/contents\/[0-9A-Z]+\/thumb/)

  // A post can be deleted from its detail view, without touching the database.
  await row.click()
  await page.getByRole('button', { name: 'Hapus', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Hapus', exact: true }).click()
  await expect(page).toHaveURL(/\/video$/)
  await expect(page.getByText('Postingan dihapus')).toBeVisible()
  await expect(page.getByRole('link', { name: /4 fakta es batu/ })).toHaveCount(0)
})

test('API dry run memvalidasi tanpa menyimpan, Setup awal dan Bantuan & API terbuka', async ({ page, request }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/api')
  const key = await createApiKey(page, 'Uji dry run')
  const auth = { authorization: `Bearer ${key}` }

  const video = readFileSync('test/fixtures/media/tegak-2s.mp4')
  const plan = await (await request.post('/api/v1/uploads', { headers: auth, data: { filename: 'dry.mp4', size: video.length, content_type: 'video/mp4' } })).json()
  await request.put(plan.url, { headers: { ...auth, 'content-type': 'video/mp4' }, data: video })
  await request.post(`/api/v1/uploads/${plan.id}/complete`, { headers: auth })
  const brands = await (await request.get('/api/v1/brands', { headers: auth })).json()
  const slug = brands.brands.find((b: { name: string }) => b.name === 'Uji Jadwal').slug
  const db = createClient({ url: 'file:.data/e2e.db' })
  const count = async () => Number((await db.execute('SELECT count(*) AS n FROM contents')).rows[0]!.n)
  const before = await count()
  const res = await request.post('/api/v1/ingest', { headers: auth, data: { brand: slug, upload_id: plan.id, idempotency_key: 'e2e-dry-1', publish_date: tomorrowJakarta(), title: 'Uji dry run', text: 'Cek saja', platforms: ['youtube'], dry_run: true } })
  expect(res.status()).toBe(200)
  expect(await res.json()).toMatchObject({ dry_run: true, duplicate: false, targets: [{ platform: 'youtube', channel: '@jitilabs', status: 'scheduled' }] })
  expect(await count()).toBe(before)
  db.close()

  await page.goto('/start')
  await expect(page.getByRole('heading', { name: 'Setup awal' })).toBeVisible()
  await page.goto('/help')
  await expect(page.getByRole('heading', { name: 'Bantuan & API', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'POST /api/v1/ingest' })).toBeVisible()
})

test('API v1: status postingan, ubah jadwal, geser, batalkan, jeda brand, kuota, hapus, dan referensi /docs', async ({ page, request }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/api')
  const key = await createApiKey(page, 'Uji API v1')
  const auth = { authorization: `Bearer ${key}` }
  const api = async (method: 'get' | 'post' | 'patch' | 'delete', path: string, data?: unknown) => {
    const res = await request[method](`/api/v1${path}`, { headers: auth, ...(data === undefined ? {} : { data }) })
    return { status: res.status(), body: await res.json() }
  }

  const video = readFileSync('test/fixtures/media/tegak-2s.mp4')
  const plan = (await api('post', '/uploads', { filename: 'v1.mp4', size: video.length, content_type: 'video/mp4' })).body
  await request.put(plan.url, { headers: { ...auth, 'content-type': 'video/mp4' }, data: video })
  const done = (await api('post', `/uploads/${plan.id}/complete`)).body.upload
  // Uploads use snake_case like the other endpoints, and invalid fields are reported by their snake_case names.
  expect(done).toMatchObject({ id: plan.id, status: 'ready', size_bytes: video.length, error_code: null, created_at: expect.stringMatching(/Z$/) })
  expect(done.checks.youtube).toMatchObject({ ok: true })
  expect((await api('post', '/uploads', { size: 10, contentType: 'video/mp4' })).body.data).toMatchObject({ code: 'invalid_input', fields: { content_type: 'unsupported_type' } })
  const slug = (await api('get', '/brands')).body.brands.find((b: { name: string }) => b.name === 'Uji Jadwal').slug
  // The day after tomorrow, so it does not clash with video Dari API tomorrow.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 2 * 86_400_000))
  const created = await api('post', '/ingest', { brand: slug, upload_id: plan.id, idempotency_key: 'e2e-v1-1', publish_date: day, title: 'Uji API v1', text: 'Cek status', schedule: { youtube: '11:00' } })
  expect(created.status).toBe(201)
  const targetId = created.body.targets[0].id

  // Post and schedule status.
  const one = await api('get', `/contents/${created.body.content_id}`)
  expect(one.body.content).toMatchObject({ id: created.body.content_id, kind: 'video', title: 'Uji API v1', targets: [{ id: targetId, platform: 'youtube', status: 'scheduled', scheduled_at: new Date(`${day}T11:00:00+07:00`).toISOString() }] })
  const list = await api('get', `/targets?brand=${slug}&status=scheduled,draft&from=${day}T10:30:00%2B07:00&to=${day}T11:30:00%2B07:00`)
  expect(list.body.targets.map((t: { id: string }) => t.id)).toEqual([targetId])
  expect((await api('get', '/accounts')).body.accounts).toContainEqual(expect.objectContaining({ handle: '@jitilabs', brands: [slug] }))

  // Reschedule. A time without a zone is rejected.
  expect((await api('patch', `/targets/${targetId}`, { scheduled_at: `${day}T12:00:00` })).body.data).toMatchObject({ code: 'invalid_input', fields: { scheduled_at: 'invalid' } })
  const moved = await api('patch', `/targets/${targetId}`, { scheduled_at: `${day}T12:30:00+07:00` })
  expect(moved.body.target.scheduled_at).toBe(new Date(`${day}T12:30:00+07:00`).toISOString())

  // Bulk shift limited to this target's time range, dry run first.
  const range = { brand: slug, days: 1, from: `${day}T12:00:00+07:00`, to: `${day}T13:00:00+07:00` }
  expect((await api('post', '/targets/bulk-shift', { ...range, dry_run: true })).body).toMatchObject({ dry_run: true, count: 1, shifted: [] })
  expect((await api('post', '/targets/bulk-shift', range)).body).toMatchObject({ count: 1, shifted: [targetId], skipped: [] })

  // Cancel, then retrying a cancelled target is rejected.
  expect((await api('post', `/targets/${targetId}/cancel`)).body.target.status).toBe('cancelled')
  expect((await api('post', `/targets/${targetId}/retry`)).body.data.code).toBe('invalid_transition')

  // Pause and resume the brand through the API.
  const paused = await api('post', `/brands/${slug}/pause`)
  expect(paused.body.paused_at).toMatch(/Z$/)
  expect((await api('get', '/brands')).body.brands.find((b: { slug: string }) => b.slug === slug).paused_at).toBe(paused.body.paused_at)
  expect((await api('post', `/brands/${slug}/resume`, { dry_run: true })).body).toMatchObject({ dry_run: true, days: 0 })
  expect((await api('post', `/brands/${slug}/resume`, {})).body).toMatchObject({ days: 0 })
  expect((await api('get', '/brands')).body.brands.find((b: { slug: string }) => b.slug === slug).paused_at).toBeNull()

  // API keys don't work on the internal dashboard routes.
  expect((await request.get('/api/contents', { headers: auth })).status()).toBe(401)
  expect((await request.post('/api/uploads', { headers: auth, data: { size: video.length, contentType: 'video/mp4' } })).status()).toBe(401)

  expect((await api('get', '/quota')).body).toMatchObject({ plan: 'ce', limits: { schedule_horizon_days: 365 } })

  // Delete the post.
  expect((await api('delete', `/contents/${created.body.content_id}`)).body).toEqual({ deleted: true })
  expect((await api('get', `/contents/${created.body.content_id}`)).status).toBe(404)

  // The spec is open without a key, the full reference lives at /docs, linked from Bantuan & API.
  const spec = await (await request.get('/api/v1/openapi.json')).json()
  expect(spec.openapi).toBe('3.1.0')
  await page.goto('/help')
  await page.getByRole('link', { name: 'Referensi API lengkap' }).click()
  await expect(page).toHaveURL(/\/docs$/)
  await expect(page.getByRole('heading', { name: 'Posmed API', level: 1 })).toBeVisible()
  await expect(page.getByText('Create a post').first()).toBeVisible()
})

test('CLI posmed: ingest video, ingest ulang tanpa duplikat, status, ubah jam, batalkan, lalu hapus', async ({ page, baseURL }) => {
  // Build the CLI first, then run it as a separate process, the way it runs on a user's server or CI.
  execFileSync('pnpm', ['--filter', 'posmed', 'build'], { stdio: 'ignore' })
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/api')
  const key = await createApiKey(page, 'Uji CLI')
  const env = { ...process.env, POSMED_URL: baseURL!, POSMED_API_KEY: key, XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'posmed-e2e-')) }
  const cli = (...args: string[]) => JSON.parse(execFileSync('node', ['packages/cli/dist/index.mjs', ...args, '--json'], { env, encoding: 'utf8' }))

  const slug = cli('brands').brands.find((b: { name: string }) => b.name === 'Uji Jadwal').slug
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 3 * 86_400_000))
  const args = ['ingest', 'test/fixtures/media/tegak-2s.mp4', '--brand', slug, '--date', day, '--title', 'Dari CLI', '--text', 'Uji CLI', '--time', 'youtube=08:00']
  const created = cli(...args)
  expect(created).toMatchObject({ duplicate: false, targets: [{ platform: 'youtube', status: 'scheduled', scheduled_at: new Date(`${day}T08:00:00+07:00`).toISOString() }] })
  // The idempotency key is derived from the file contents, brand, and date, so a rerun creates no duplicates.
  expect(cli(...args)).toMatchObject({ content_id: created.content_id, duplicate: true })

  const targetId = created.targets[0].id
  expect(cli('status', created.content_id).content).toMatchObject({ title: 'Dari CLI', targets: [{ id: targetId, status: 'scheduled' }] })
  expect(cli('reschedule', targetId, `${day}T08:30:00+07:00`).target.scheduled_at).toBe(new Date(`${day}T08:30:00+07:00`).toISOString())
  expect(cli('cancel', targetId).target.status).toBe('cancelled')
  expect(cli('delete', created.content_id, '--yes')).toEqual({ deleted: true })

  // Errors are reported as JSON with a code, and the process exits with status 1.
  let failed: { status: number, stdout: string } | null = null
  try {
    execFileSync('node', ['packages/cli/dist/index.mjs', 'status', created.content_id, '--json'], { env, encoding: 'utf8' })
  }
  catch (err) {
    failed = err as { status: number, stdout: string }
  }
  expect(failed?.status).toBe(1)
  expect(JSON.parse(failed!.stdout)).toMatchObject({ error: { code: 'not_found' } })
})

test('MCP: agen mengunggah video, mencoba dry run, membuat postingan, mengubah jam, lalu membatalkan', async ({ page, request }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/settings/api')
  const key = await createApiKey(page, 'Uji MCP')
  const auth = { authorization: `Bearer ${key}` }
  let seq = 0
  const rpc = async (method: string, params?: unknown) => (await (await request.post('/mcp', { headers: auth, data: { jsonrpc: '2.0', id: ++seq, method, params } })).json())
  const tool = async (name: string, args: Record<string, unknown> = {}) => (await rpc('tools/call', { name, arguments: args })).result

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })
  expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'posmed' }, capabilities: { tools: {} } })
  expect((await request.post('/mcp', { headers: auth, data: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status()).toBe(202)
  expect((await rpc('tools/list')).result.tools.map((t: { name: string }) => t.name)).toEqual(['list_brands', 'list_accounts', 'get_upload_url', 'complete_upload', 'create_post', 'list_schedule', 'get_post_status', 'reschedule', 'cancel_post'])

  const slug = (await tool('list_brands')).structuredContent.brands.find((b: { name: string }) => b.name === 'Uji Jadwal').slug
  const video = readFileSync('test/fixtures/media/tegak-2s.mp4')
  const plan = (await tool('get_upload_url', { filename: 'mcp.mp4', size: video.length })).structuredContent
  expect(plan.mode).toBe('local')
  await request.put(plan.url, { headers: { ...plan.headers, ...auth }, data: video })
  expect((await tool('complete_upload', { upload_id: plan.id })).structuredContent.upload).toMatchObject({ status: 'ready' })

  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + 4 * 86_400_000))
  const post = { brand: slug, upload_id: plan.id, publish_date: day, title: 'Dari agen', text: 'Uji MCP', schedule: { youtube: '13:00' } }
  const dry = await tool('create_post', { ...post, dry_run: true })
  expect(dry).toMatchObject({ isError: false, structuredContent: { dry_run: true, targets: [{ platform: 'youtube', status: 'scheduled' }] } })
  const created = (await tool('create_post', post)).structuredContent
  expect(created).toMatchObject({ duplicate: false, targets: [{ platform: 'youtube' }] })
  // Calling create_post again with the same upload creates no duplicate.
  expect((await tool('create_post', post)).structuredContent).toMatchObject({ content_id: created.content_id, duplicate: true })

  const status = (await tool('get_post_status', { content_id: created.content_id })).structuredContent.content
  expect(status).toMatchObject({ title: 'Dari agen', targets: [{ status: 'scheduled' }] })
  const moved = (await tool('reschedule', { target_id: status.targets[0].id, scheduled_at: `${day}T13:30:00+07:00` })).structuredContent
  expect(moved.target.scheduled_at).toBe(new Date(`${day}T13:30:00+07:00`).toISOString())
  const cancelled = (await tool('cancel_post', { content_id: created.content_id })).structuredContent
  expect(cancelled).toMatchObject({ cancelled: [{ status: 'cancelled' }], failed: [] })

  // The model reads errors as tool results. Without an API key the request gets a 401.
  expect(await tool('get_post_status', { content_id: 'TIDAK-ADA' })).toMatchObject({ isError: true, content: [{ text: 'Error: not_found' }] })
  const anon = await request.post('/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, maxRedirects: 0 })
  expect(anon.status()).toBe(401)
  expect(await anon.json()).toEqual({ error: { code: 'invalid_api_key' } })
  expect((await request.get('/mcp', { headers: auth, maxRedirects: 0 })).status()).toBe(405)

  await page.goto('/help')
  await expect(page.getByText('claude mcp add --transport http posmed http://127.0.0.1:3200/mcp')).toBeVisible()
})

test('webhook keluar: kirim uji bertanda tangan ke penerima, langganan kalender iCal dibuat, ditarik, lalu dicabut', async ({ page, request }) => {
  // Local webhook receiver. The e2e server runs with POSMED_WEBHOOK_ALLOW_PRIVATE=1 so local addresses are allowed.
  const received: { headers: Record<string, string | string[] | undefined>, body: string }[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => {
      body += c
    })
    req.on('end', () => {
      received.push({ headers: req.headers, body })
      res.writeHead(204).end()
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  try {
    await login(page, OWNER.email, OWNER.password)
    await page.goto('/settings/webhooks')
    const panel = page.locator('#webhook')
    await panel.getByLabel('URL penerima').fill(`http://127.0.0.1:${port}/hook`)
    await expect(panel.getByLabel('Postingan tayang di salah satu akun')).toBeChecked()
    await expect(panel.getByLabel('Video TikTok menunggu diselesaikan di aplikasi')).not.toBeChecked()
    await panel.getByRole('button', { name: 'Tambah webhook' }).click()
    const secret = await panel.getByLabel('Secret webhook').inputValue()
    expect(secret).toMatch(/^whsec_[0-9a-f]{48}$/)
    await panel.getByRole('button', { name: 'Kirim uji' }).click()
    await expect(page.getByText('Kiriman uji diterima (204)')).toBeVisible()
    expect(received).toHaveLength(1)
    const [hit] = received
    expect(JSON.parse(hit!.body)).toMatchObject({ version: 1, event: 'ping' })
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(String(hit!.headers['x-posmed-signature']))!
    expect(v1).toBe(createHmac('sha256', secret).update(`${t}.${hit!.body}`).digest('hex'))
    await expect(panel.getByText(/^tayang, gagal · terakhir/)).toBeVisible()
    await panel.getByRole('button', { name: 'Riwayat' }).click()
    await expect(panel.getByText('Terkirim', { exact: true })).toBeVisible()
    // Rejecting local addresses without the special flag is covered by unit tests, here a non-URL is enough.
    await panel.getByLabel('URL penerima').fill('bukan alamat')
    await panel.getByRole('button', { name: 'Tambah webhook' }).click()
    await expect(panel.getByText('Bukan URL yang valid.')).toBeVisible()
    await panel.getByRole('button', { name: 'Hapus webhook' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Hapus webhook' }).click()
    await expect(page.getByText('Webhook dihapus')).toBeVisible()
  }
  finally {
    server.close()
  }

  // Calendar subscription from Jadwal.
  await page.goto('/schedule')
  await page.getByRole('link', { name: 'Langganan kalender' }).click()
  await expect(page).toHaveURL(/\/settings\/notifications#kalender$/)
  const feeds = page.locator('#kalender')
  await feeds.getByRole('button', { name: 'Buat feed' }).click()
  const feedDialog = page.getByRole('dialog')
  await feedDialog.getByLabel('Nama feed').fill('Kalender HP')
  await feedDialog.getByRole('button', { name: 'Buat feed' }).click()
  const feedUrl = await feedDialog.getByLabel('Alamat feed kalender').inputValue()
  expect(feedUrl).toMatch(/\/api\/workspaces\/[0-9A-Z]+\/schedule\.ics\?token=/)
  await expect(feedDialog.getByRole('link', { name: 'Tambah ke Google Calendar' })).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/)
  // Closing the modal drops the URL from the page.
  await feedDialog.getByRole('button', { name: 'Selesai' }).click()
  await expect(feeds.getByLabel('Alamat feed kalender')).toHaveCount(0)
  const ics = await request.get(new URL(feedUrl).pathname + new URL(feedUrl).search)
  expect(ics.headers()['content-type']).toContain('text/calendar')
  const text = await ics.text()
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/)
  expect(text).toContain('X-WR-CALNAME:Posmed · Kalender HP')
  expect(text).toContain('SUMMARY:[Terjadwal] Dari API · YouTube @jitilabs')
  await page.reload()
  await expect(feeds.getByText(/terakhir ditarik/)).toBeVisible()
  await feeds.getByRole('button', { name: 'Cabut' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cabut' }).click()
  await expect(page.getByText('Feed Kalender HP dicabut')).toBeVisible()
  expect((await request.get(new URL(feedUrl).pathname + new URL(feedUrl).search)).status()).toBe(404)
})

test('aktifkan 2FA, masuk dengan kode authenticator, lalu dengan kode cadangan', async ({ page }) => {
  await login(page, OWNER.email, OWNER.password)
  await page.goto('/profile/two-factor')
  // Scoped to the 2FA panel, which has its own password field.
  const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Verifikasi dua langkah' }) })
  await panel.getByRole('button', { name: 'Aktifkan 2FA' }).click()
  const secret = (await panel.locator('code').innerText()).replace(/\s+/g, '')
  const totp = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 })
  await panel.getByLabel('Kode 6 digit').fill(totp.generate())
  await panel.getByLabel('Password sekarang').fill(OWNER.password)
  await panel.getByRole('button', { name: 'Aktifkan', exact: true }).click()
  await expect(panel.getByText('Simpan kode cadangan ini')).toBeVisible()
  const backup = (await panel.locator('ul.tech li').first().innerText()).trim()
  await panel.getByRole('button', { name: 'Sudah saya simpan' }).click()
  await expect(panel.getByText('Aktif', { exact: true })).toBeVisible()

  // Code for the next 30 seconds, because the current one was already used when enabling 2FA.
  await page.context().clearCookies()
  await page.goto('/login')
  await page.getByLabel('Email').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.getByLabel('Kode 6 digit atau kode cadangan').fill(totp.generate({ timestamp: Date.now() + 30_000 }))
  await page.getByRole('button', { name: 'Verifikasi' }).click()
  await expect(page.getByRole('heading', { name: 'Beranda' })).toBeVisible()

  for (const attempt of ['pertama', 'kedua'] as const) {
    await page.context().clearCookies()
    await page.goto('/login')
    await page.getByLabel('Email').fill(OWNER.email)
    await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await page.getByLabel('Kode 6 digit atau kode cadangan').fill(backup)
    await page.getByRole('button', { name: 'Verifikasi' }).click()
    if (attempt === 'pertama') await expect(page.getByRole('heading', { name: 'Beranda' })).toBeVisible()
    else await expect(page.getByText('Kode salah atau sudah dipakai.')).toBeVisible()
  }
})
