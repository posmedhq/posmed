# Setelah terpasang

Urutan ini juga ada di halaman **Setup awal** yang ditautkan dari Beranda, lengkap dengan tanda langkah yang sudah selesai.

## 1. Akun pemilik

Halaman **Setup** hanya muncul sekali, untuk akun pertama. Pakai email yang kamu pegang dan password yang panjang. Setelah masuk, aktifkan **verifikasi dua langkah** di Pengaturan › Keamanan.

Anggota tim lain diundang lewat Pengaturan › Tim. Linknya bisa disalin dan dikirim lewat chat kalau email belum diatur.

## 2. Penyimpanan video

Pengaturan › Penyimpanan. Video dan foto disimpan di penyimpanan milikmu, Posmed hanya menyimpan jadwal.

| Pilihan | Cocok untuk | Catatan |
| --- | --- | --- |
| **Cloudflare R2** | Hampir semua | 10 GB gratis, tanpa biaya unduh. Tidak perlu domain publik. |
| AWS S3, Backblaze B2, MinIO | Yang sudah punya | Semua lewat S3 API. |
| **Disk server** | Docker saja | Tanpa bucket. Instagram dan Facebook butuh `POSMED_PUBLIC_URL` dengan HTTPS publik. |

Setelah diisi, klik **Tes tulis-baca**. Unggahan baru bisa dilakukan setelah tes lolos. Untuk bucket, tes ini juga mengecek CORS supaya browser bisa mengunggah langsung ke bucket. Bucket harus mengizinkan alamat Posmed-mu untuk PUT, GET, dan HEAD, dengan header `content-type` dan `ETag` terbuka:

- **R2 dan S3:** tempel kebijakan CORS yang ditampilkan Posmed setelah tes ke pengaturan CORS bucket.
- **Backblaze B2:** pengaturan CORS di web B2 hanya untuk download. Pakai B2 CLI, `b2 bucket update --cors-rules` dengan operasi `s3_put`, `s3_get`, dan `s3_head`.
- **MinIO:** atur lewat `mc` atau variabel `MINIO_API_CORS_ALLOW_ORIGIN`.

Video lama bisa dihapus otomatis setelah sekian hari lewat pengaturan **Retensi** di halaman yang sama. Thumbnail dan link postingan tetap tersimpan.

## 3. App platform

Pengaturan › Platform. Posmed tidak meminjamkan app, jadi kamu membuat app sendiri di tiap platform lalu menempelkan ID dan secret-nya. Panduan langkah demi langkah ada di halaman itu, lengkap dengan redirect URI milik servermu yang tinggal disalin.

| Platform | Tempat membuat app | Yang ditempel ke Posmed |
| --- | --- | --- |
| YouTube | Google Cloud Console | Client ID, Client secret |
| Facebook dan Instagram | Meta for Developers (satu app untuk keduanya) | App ID, App secret, Config ID |
| TikTok | TikTok for Developers | Client key, Client secret, mode app |

Klik **Simpan dan tes** setiap selesai. Baca juga [Batas dan review tiap platform](platform.md) sebelum mulai, karena tiap platform punya aturan sendiri sebelum app-nya lolos review.

## 4. Akun sosmed

Menu **Akun sosmed** › Hubungkan. Login dengan akun yang mau dipakai, lalu izinkan Posmed. Token disimpan terenkripsi, tidak pernah ditampilkan ulang. Akun yang tokennya akan kedaluwarsa diingatkan lewat notifikasi sebelum waktunya.

## 5. Brand

Menu **Brand** › Buat brand. Satu brand berisi beberapa akun dengan isi yang sama, misalnya channel YouTube dan akun Instagram milik satu usaha. Atur jam tayang default per akun dan zona waktu brand.

## 6. Postingan pertama

Tombol **Unggah video** di atas. Pilih brand, unggah MP4 vertikal (atau foto), isi judul dan caption, lalu jadwalkan. Sebelum disimpan, Posmed menunjukkan akun mana yang menerima video itu dan alasan kalau ada yang menolak, misalnya video terlalu panjang untuk Shorts.

Postingan dikirim oleh pekerjaan terjadwal tiap menit. Hasilnya tampil di Jadwal, detail video, dan Notifikasi.

## 7. Opsional

- **Notifikasi Telegram**: Pengaturan › Notifikasi.
- **API key** dan **webhook keluar**: Pengaturan › API key dan Pengaturan › Webhook.
- **Langganan kalender** (iCal): Pengaturan › Notifikasi.
- **CLI dan MCP** untuk otomasi dan agen AI: halaman Bantuan & API.
