# Memasang dengan Docker

Butuh server Linux dengan Docker dan Docker Compose, RAM 1 GB sudah cukup. Image tersedia untuk `amd64` dan `arm64`.

## 1. Jalankan

```bash
mkdir posmed && cd posmed
curl -O https://raw.githubusercontent.com/posmedhq/posmed/main/docker-compose.yml
docker compose up -d
```

Buka `http://IP-SERVER:3000`. Kamu langsung diarahkan ke halaman **Setup** untuk membuat akun pemilik. Lanjutkan ke [Setelah terpasang](setelah-pasang.md).

Saat pertama jalan, Posmed membuat:

- database `posmed.db`,
- folder `media` untuk video kalau memakai disk server,
- file `.posmed-secrets` berisi `PASSWORD_PEPPER` dan `ENCRYPTION_KEY`.

Semuanya ada di volume `posmed-data`. **Backup volume ini utuh, termasuk `.posmed-secrets`.** Tanpa file itu, password semua akun dan token akun sosmed tidak bisa dibaca lagi. Lihat [Update dan backup](update-backup.md).

## 2. Pasang HTTPS dan domain

Untuk dipakai sungguhan, Posmed harus bisa dibuka lewat HTTPS dari internet:

- Login Instagram, TikTok (platform Web), dan Facebook untuk server selain localhost wajib HTTPS.
- Video dikirim langsung oleh Posmed ke Instagram dan Facebook. Foto dan cover Instagram diambil Instagram lewat link, jadi kalau file disimpan di disk server, `POSMED_PUBLIC_URL` harus HTTPS dan bisa dibuka dari internet.

Pilih salah satu reverse proxy. Contoh dengan **Caddy**, yang mengurus sertifikat HTTPS sendiri:

```
posmed.contoh.id {
  reverse_proxy 127.0.0.1:3000
}
```

Atau **Cloudflare Tunnel** kalau server tidak punya IP publik: arahkan tunnel ke `http://localhost:3000`.

Setelah itu buat file `.env` di sebelah `docker-compose.yml`:

```bash
POSMED_PUBLIC_URL=https://posmed.contoh.id
POSMED_TRUST_PROXY=1
```

Lalu jalankan ulang dengan `docker compose up -d`.

- `POSMED_PUBLIC_URL` dipakai untuk redirect URI login platform, link undangan, email, dan alamat foto untuk Instagram. Tanpa garis miring di akhir. **Email lupa password hanya dikirim kalau ini diisi**, supaya link reset tidak bisa dibelokkan lewat header palsu.
- `POSMED_TRUST_PROXY=1` membuat Posmed membaca IP pengguna dari header proxy, supaya pembatasan percobaan login tepat sasaran. Jangan diisi kalau port 3000 terbuka langsung ke internet.

Kalau HTTPS sudah jalan, tutup port 3000 dari luar, misalnya dengan mengubah `ports` di `docker-compose.yml` menjadi `"127.0.0.1:3000:3000"`.

## 3. Pengaturan lain (opsional)

Semua diisi di `.env`, lalu `docker compose up -d`:

| Env | Fungsi |
| --- | --- |
| `POSMED_PORT` | Port di server, bawaan `3000`. |
| `POSMED_EMAIL_PROVIDER`, `POSMED_EMAIL_API_KEY`, `POSMED_EMAIL_FROM` | Email untuk lupa password dan undangan anggota. Provider: `resend`, `brevo`, `postmark`, `mailgun`, `sendgrid`, `mailersend`, `mailtrap`. Domain pengirim harus terverifikasi di provider. |
| `POSMED_STORAGE_ALLOW_PRIVATE=1` | Izinkan penyimpanan MinIO di jaringan server sendiri, misalnya `http://minio:9000` di Compose yang sama. Tanpa ini alamat internal ditolak. |
| `POSMED_API_RATE_PER_MINUTE`, `POSMED_API_UPLOAD_RATE_PER_MINUTE` | Batas request REST API dan MCP per API key, bawaan 120 dan 30 per menit. Naikkan kalau script atau agen AI-mu memang butuh lebih. |
| `PASSWORD_PEPPER`, `ENCRYPTION_KEY` | Rahasia sendiri, kalau tidak ingin dibuat otomatis. Masing-masing `openssl rand -base64 32`. Jangan diubah setelah ada data. |

Tanpa email, password bisa direset dari server:

```bash
docker compose exec posmed reset-password email@contoh.id
docker compose exec posmed reset-password email@contoh.id --disable-2fa   # sekalian matikan 2FA
```

## Membangun image sendiri

Kalau tidak ingin memakai image dari registry, clone repo lalu:

```bash
git clone https://github.com/posmedhq/posmed.git
cd posmed
docker compose up -d --build
```
