# Memasang di Cloudflare Workers

Posmed berjalan sebagai satu Worker dengan database D1 dan Cron Trigger tiap menit untuk mengirim postingan terjadwal. Tidak ada server yang harus dirawat.

**Paket Workers Paid (USD 5 per bulan) disarankan.** Hash password memakai CPU lebih dari batas paket Free, sehingga login bisa gagal sesekali di paket Free.

## Cara cepat: tombol Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/posmedhq/posmed)

1. Klik tombol di atas dan masuk ke akun Cloudflare.
2. Cloudflare membuat salinan repo di akun GitHub atau GitLab-mu, dan database D1 untuk Posmed.
3. Saat diminta, isi dua rahasia. Buat masing-masing dengan `openssl rand -base64 32`, nilainya harus berbeda:
   - `PASSWORD_PEPPER`
   - `ENCRYPTION_KEY`
   Simpan keduanya di tempat aman. Jangan diubah setelah ada akun.
4. Tunggu build dan deploy selesai, lalu buka alamat `*.workers.dev` yang muncul.
5. **Segera buat akun pemilik** di halaman Setup. Lanjutkan ke [Setelah terpasang](setelah-pasang.md).

Setiap push ke repo salinanmu akan di-deploy ulang otomatis, termasuk migrasi database.

## Cara manual

Butuh Node 24 dan pnpm 10.

```bash
git clone https://github.com/posmedhq/posmed.git
cd posmed
pnpm install
npx wrangler login
npx wrangler d1 create posmed                       # catat database_id
pnpm build:workers
POSMED_D1_ID=<database_id> pnpm deploy:workers      # migrasi D1 lalu deploy
openssl rand -base64 32 | npx wrangler secret put PASSWORD_PEPPER
openssl rand -base64 32 | npx wrangler secret put ENCRYPTION_KEY
```

`pnpm deploy:workers` membuat `wrangler.deploy.toml` (tidak ikut git) berisi ID database milikmu, jadi `wrangler.toml` di repo tidak perlu diubah dan update dari repo resmi tetap mudah. Nama Worker bisa diganti lewat `POSMED_WORKER_NAME`.

Sebelum `PASSWORD_PEPPER` terpasang, halaman Setup menolak membuat akun, jadi tidak ada orang lain yang bisa mengambil alih servermu di antara deploy dan pengisian rahasia.

## Domain sendiri

Di dashboard Cloudflare, buka Worker Posmed › Settings › Domains & Routes › Add › Custom domain. Domain harus sudah dikelola di Cloudflare. HTTPS dibuat otomatis.

Setelah memakai domain sendiri, isi juga secret `POSMED_PUBLIC_URL` (misalnya `https://posmed.contoh.id`) supaya redirect URI login platform tetap sama walau Worker dibuka dari alamat lain. Simpan sebagai **secret**, bukan variabel biasa, karena variabel yang hanya diisi di dashboard terhapus setiap deploy.

## Pengaturan lain (opsional)

Isi sebagai secret di Worker › Settings › Variables and Secrets, atau `npx wrangler secret put <NAMA>`:

| Nama | Fungsi |
| --- | --- |
| `POSMED_PUBLIC_URL` | Alamat publik Posmed, lihat di atas. |
| `POSMED_EMAIL_PROVIDER`, `POSMED_EMAIL_API_KEY`, `POSMED_EMAIL_FROM` | Email untuk lupa password dan undangan. Lihat [Docker](docker.md#3-pengaturan-lain-opsional) untuk daftar provider. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile di halaman masuk dan setup. Pilih jenis widget Invisible. |

Tanpa email, password direset dari komputermu (butuh repo dan login wrangler):

```bash
PASSWORD_PEPPER=<nilai yang sama dengan di Worker> pnpm reset-password email@contoh.id --d1 posmed --remote
```

## Deploy otomatis dari fork

Kalau memasang dengan cara manual dari fork, sambungkan fork itu lewat **Workers Builds** di dashboard Worker:

- Build command: `pnpm build:workers`
- Deploy command: `pnpm deploy:workers`
- Build variables: `POSMED_D1_ID`, `POSMED_D1_NAME` (nama database), dan `POSMED_WORKER_NAME` (nama Worker di dashboard).
