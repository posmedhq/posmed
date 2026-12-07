<p align="center">
  <img src="public/logo.png" alt="Posmed" width="72" height="72">
</p>

<h1 align="center">Posmed</h1>

<p align="center">
  <strong>Sekali unggah, semua tayang.</strong><br>
  Penjadwal video pendek open source untuk YouTube Shorts, Instagram Reels, TikTok, Facebook, dan Threads.<br>
  Pasang sendiri di Docker atau Cloudflare Workers, dengan app platform dan penyimpanan milikmu.
</p>

<p align="center">
  <a href="https://github.com/posmedhq/posmed/actions/workflows/ci.yml"><img src="https://github.com/posmedhq/posmed/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/lisensi-AGPL--3.0-blue" alt="Lisensi AGPL-3.0">
  <img src="https://img.shields.io/badge/status-dalam%20pengembangan-orange" alt="Status dalam pengembangan">
</p>

> [!NOTE]
> Posmed masih versi awal (0.x). Alur utama sudah dipakai di produksi untuk YouTube dan TikTok, tapi bisa ada perubahan besar sebelum `1.0.0`. Backup data sebelum update.

## Kenapa Posmed

Kebanyakan penjadwal media sosial meminjamkan app dan kuota milik mereka. Kalau app mereka ditangguhkan platform, semua penggunanya ikut berhenti. Posmed mengambil jalan lain:

- **Data dan app di tanganmu.** Video disimpan di bucket atau disk milikmu, dan akun sosmed terhubung lewat app platform milikmu sendiri. Kuota tidak dibagi dengan orang lain.
- **Fokus video pendek.** Satu video, satu caption, dikirim ke Shorts, Reels, TikTok, Facebook, dan Threads, masing-masing dengan jam tayangnya sendiri.
- **Jujur soal batas platform.** Durasi dan ukuran dicek sebelum dijadwalkan, dan alur yang memang butuh langkah manual (misalnya TikTok sebelum audit) ditulis apa adanya.
- **API untuk otomasi.** Video dari pipeline, script, atau CI bisa langsung masuk jadwal.
- **Brand, bukan daftar akun.** Satu brand berisi beberapa akun dengan isi yang sama dan jam tayang default per akun.

## Fitur

- **Upload sekali, tayang di banyak akun.** YouTube Shorts, Instagram Reels dan foto, Facebook Reels dan foto, TikTok (Direct Post), dan Threads, masing-masing dengan jam tayang sendiri.
- **Brand.** Kumpulan akun dengan jam tayang default per akun, jadi menjadwalkan cukup pilih brand.
- **Kalender jadwal** dengan geser untuk mengubah jam, dan riwayat tiap video.
- **Validasi per platform** sebelum dijadwalkan: durasi, ukuran, caption, dan aturan khusus seperti panel TikTok. Batasan tiap platform dirangkum di [docs/batasan-platform.md](docs/batasan-platform.md).
- **Upload besar** sampai 5 GB lewat multipart, dengan cover custom.
- **Notifikasi** Telegram dan email saat video tayang atau gagal.
- **REST API, CLI ([`posmed` di npm](packages/cli)), server MCP (`/mcp`), webhook keluar, dan feed iCal** untuk otomasi.
- **Tim** dengan peran Pemilik dan Editor, undangan lewat link, 2FA (TOTP), sesi yang bisa dicabut, dan Cloudflare Turnstile opsional.
- **Penyimpanan** S3 (Cloudflare R2, AWS S3, Backblaze B2, MinIO) atau disk server.
- **Dua bahasa** (Indonesia dan Inggris) dan mode gelap.

## Edisi

Posmed adalah satu codebase dengan dua edisi.

| | Community Edition | Cloud |
| --- | --- | --- |
| Dipasang di | Server atau akun Cloudflare milikmu | Dikelola tim Posmed |
| App platform (Google, Meta, TikTok) | Milikmu sendiri | Milik Posmed, tinggal hubungkan |
| Penyimpanan | Bucket S3 milikmu atau disk server | Penyimpanan Posmed atau bucket milikmu |
| Kuota post dan akun | Tanpa batas dari Posmed | Sesuai paket |
| Biaya | Gratis | Berlangganan |

Repo ini adalah inti dan Community Edition. Fitur khusus cloud (daftar publik, SSO, paket, tagihan, admin) ada di layer terpisah yang meng-extend inti ini.

## Mencoba di lokal

Butuh Node 24 (`nvm use`) dan pnpm 10.

```bash
git clone https://github.com/posmedhq/posmed.git
cd posmed
pnpm install
pnpm dev
```

Buka `http://localhost:3000`. Database SQLite dibuat otomatis di `.data/posmed.db`, lalu kamu diarahkan ke `/setup` untuk membuat akun pemilik. Saat pengembangan, `PASSWORD_PEPPER` dan `ENCRYPTION_KEY` boleh kosong karena server memakai nilai cadangan khusus pengembangan.

## Memasang

Panduan lengkap ada di folder [`guide/`](guide/README.md): [Docker](guide/docker.md), [Cloudflare Workers](guide/cloudflare-workers.md), [setelah terpasang](guide/setelah-pasang.md), [batas dan review tiap platform](guide/platform.md), serta [update dan backup](guide/update-backup.md). Ringkasnya:

**Docker**

```bash
curl -O https://raw.githubusercontent.com/posmedhq/posmed/main/docker-compose.yml
docker compose up -d
```

Buka `http://localhost:3000` dan buat akun pemilik. Database, file unggahan, dan rahasia `PASSWORD_PEPPER` serta `ENCRYPTION_KEY` (dibuat otomatis saat pertama jalan, di `/data/.posmed-secrets`) tersimpan di volume `posmed-data`. Backup volume itu utuh, termasuk file rahasianya.

Untuk dipakai dari internet, pasang di belakang reverse proxy HTTPS (Caddy, Nginx, Cloudflare Tunnel), lalu isi `POSMED_PUBLIC_URL` dan `POSMED_TRUST_PROXY=1` di file `.env` di sebelah `docker-compose.yml`. Instagram dan Facebook butuh alamat HTTPS publik.

Image resmi `ghcr.io/posmedhq/posmed` terbit di setiap rilis. Untuk membangun dari source, jalankan `docker compose up -d --build` di folder repo ini.

**Cloudflare Workers dan D1**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/posmedhq/posmed)

Tombol di atas membuat salinan repo di akunmu, membuat database D1, meminta `PASSWORD_PEPPER` dan `ENCRYPTION_KEY` (buat masing-masing dengan `openssl rand -base64 32`), lalu menjalankan migrasi dan deploy. Cara manual:

```bash
npx wrangler d1 create posmed                       # catat database_id
pnpm build:workers
POSMED_D1_ID=<database_id> pnpm deploy:workers      # migrasi D1 lalu deploy
openssl rand -base64 32 | npx wrangler secret put PASSWORD_PEPPER
openssl rand -base64 32 | npx wrangler secret put ENCRYPTION_KEY
```

`pnpm deploy:workers` memakai salinan `wrangler.toml` dengan ID database milikmu, dan nama Worker dari `POSMED_WORKER_NAME` kalau diisi (`wrangler.deploy.toml`, tidak ikut git), jadi `wrangler.toml` di repo tidak perlu diubah dan tetap mudah diperbarui. Simpan `PASSWORD_PEPPER`, `ENCRYPTION_KEY`, dan nilai lain sebagai secret, bukan variabel biasa, karena variabel yang hanya diisi di dashboard dihapus setiap deploy.

Untuk deploy otomatis setiap push, sambungkan repo forkmu lewat Workers Builds di dashboard Cloudflare: build command `pnpm build:workers`, deploy command `pnpm deploy:workers`, dan build variable `POSMED_D1_ID`, `POSMED_D1_NAME`, serta `POSMED_WORKER_NAME` (sama dengan nama Worker di dashboard).

Sebelum `PASSWORD_PEPPER` diisi, halaman `/setup` menolak membuat akun, jadi tidak ada orang lain yang bisa mengambil alih. Buka `/setup` dan buat akun pemilik segera setelah secret terpasang. Paket Workers Paid disarankan, karena hash password bisa melewati batas CPU paket Free.

## Konfigurasi

| Env | Wajib | Fungsi |
| --- | --- | --- |
| `PASSWORD_PEPPER` | Ya (Docker membuatnya otomatis) | Dicampur ke hash password. Tidak boleh berubah setelah ada akun. |
| `ENCRYPTION_KEY` | Ya (Docker membuatnya otomatis) | 32 byte base64 untuk mengenkripsi rahasia di database, misalnya secret 2FA. Tidak boleh berubah. |
| `POSMED_PUBLIC_URL` | Disarankan di Docker | Alamat publik untuk link undangan, email, dan redirect URI OAuth. |
| `POSMED_DATABASE_URL` | Tidak | Database libSQL, bawaan `file:.data/posmed.db` (di image Docker `file:/data/posmed.db`). |
| `POSMED_TRUST_PROXY` | Tidak | Isi `1` kalau Docker di belakang reverse proxy, supaya IP pengguna terbaca benar. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Tidak | Cloudflare Turnstile di halaman masuk dan setup. Pilih jenis widget Invisible. |

Contoh lengkap ada di `.env.example`. Di Workers, secret diisi lewat `npx wrangler secret put`, dan nilai biasa lewat `[vars]` di `wrangler.toml`.

Kalau pemilik akun lupa password atau kehilangan HP untuk 2FA:

```bash
docker compose exec posmed reset-password email@contoh.id                     # Docker
PASSWORD_PEPPER=... pnpm reset-password email@contoh.id                       # lokal dari source
PASSWORD_PEPPER=... pnpm reset-password email@contoh.id --d1 posmed --remote  # Workers
```

Tambahkan `--disable-2fa` untuk sekalian mematikan verifikasi dua langkah. Semua sesi akun itu ikut dicabut.

## Stack

- [Nuxt 4](https://nuxt.com) dan Vue 3 dengan TypeScript strict, satu codebase untuk UI dan API.
- [Drizzle ORM](https://orm.drizzle.team) di atas Cloudflare D1 (Workers) dan libSQL (Docker), dengan migrasi yang sama untuk keduanya.
- Tailwind CSS 4, font Inter, ikon Lucide dan Simple Icons, semuanya dibundel tanpa CDN.
- WebCrypto untuk hash password (PBKDF2), enkripsi (AES-GCM), dan TOTP, jadi kode yang sama jalan di Workers dan Node.
- Vitest untuk unit test dan Playwright untuk uji end-to-end.

## Pengembangan

| Perintah | Fungsi |
| --- | --- |
| `pnpm dev` | Server pengembangan |
| `pnpm lint` | ESLint, termasuk larangan mengimpor layer cloud dari kode inti |
| `pnpm typecheck` | Pemeriksaan tipe |
| `pnpm test` | Unit test |
| `pnpm test:e2e` | Uji end-to-end di build Node, jalankan `pnpm build:node` dulu |
| `pnpm build:node` | Build untuk Docker, preset `node-server` |
| `pnpm build:workers` | Build untuk Cloudflare Workers, preset `cloudflare_module` |
| `pnpm deploy:workers` | Migrasi D1 lalu deploy ke Workers, butuh `POSMED_D1_ID` |
| `pnpm smoke <ce\|cloud>` | Menyalakan build Node dan mengecek endpoint dasar |
| `pnpm db:generate` | Membuat migrasi baru dari skema di `server/db/schema` |
| `pnpm db:d1:local` | Menjalankan migrasi ke D1 lokal untuk `wrangler dev` |

Aturan yang dijaga di kode inti:

- Tidak memakai `db.transaction` karena D1 menolaknya. Perubahan yang harus atomik lewat `batch`.
- Setiap query ke data milik tim lewat `scoped(db, workspaceId)`, dan isolasinya diuji.
- Tidak ada SQL mentah di kode aplikasi, supaya PostgreSQL atau MySQL bisa didukung nanti.
- Semua teks lewat berkas terjemahan di `i18n/locales`.
- Kode inti tidak pernah mengimpor layer cloud. Edisi ditentukan saat build lewat `POSMED_EDITION`.

## Berkontribusi

Laporan error lewat [Issues](https://github.com/posmedhq/posmed/issues). Pertanyaan, bantuan pasang, dan usulan fitur lewat [Discussions](https://github.com/posmedhq/posmed/discussions). Pull request dari luar belum diterima karena perjanjian kontributor (CLA) belum disiapkan, alasannya ada di [CONTRIBUTING.md](CONTRIBUTING.md). Kalau ingin mengubah kodenya, silakan fork sesuai lisensi.

## Keamanan

Jangan melaporkan celah keamanan lewat issue publik. Gunakan [laporan kerentanan privat](https://github.com/posmedhq/posmed/security/advisories/new) di GitHub, detailnya ada di [SECURITY.md](SECURITY.md).

## Lisensi

Community Edition berlisensi [AGPL-3.0-or-later](LICENSE), dengan syarat tambahan di [NOTICE](NOTICE):

- Kamu bebas memakai, mengubah, dan memasang Posmed untuk dirimu atau timmu.
- Kalau menjalankan versi yang diubah sebagai layanan untuk orang lain, kode perubahannya wajib dibuka dengan lisensi yang sama.
- Tulisan "Dibuat dengan Posmed" beserta tautannya di footer wajib dipertahankan.
- Nama dan logo Posmed adalah merek, diatur di [TRADEMARK.md](TRADEMARK.md). Fork yang disebarkan atau dijalankan sebagai layanan wajib memakai nama dan logo sendiri, dan boleh menyebut dirinya "berbasis Posmed".

Lisensi komersial untuk whitelabel (nama, logo, dan warna sendiri, tanpa atribusi) akan tersedia terpisah.
