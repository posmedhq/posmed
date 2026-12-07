# Panduan Posmed Community Edition

Panduan ini untuk kamu yang memasang Posmed sendiri. Urutannya:

1. **Pasang** di salah satu tempat:
   - [Docker](docker.md), di VPS, server kantor, atau komputer yang menyala terus.
   - [Cloudflare Workers](cloudflare-workers.md), tanpa server sendiri.
2. [Setelah terpasang](setelah-pasang.md): akun pemilik, penyimpanan video, app platform, akun sosmed, brand, lalu postingan pertama.
3. [Batas dan review tiap platform](platform.md): apa yang bisa langsung jalan, apa yang butuh review, dan batas durasi serta ukuran.
4. [Update dan backup](update-backup.md).

## Mana yang dipilih

| | Docker | Cloudflare Workers |
| --- | --- | --- |
| Butuh | Server dengan Docker, domain, dan HTTPS (reverse proxy) | Akun Cloudflare |
| Biaya | Harga server | Paket Workers Paid USD 5 per bulan disarankan |
| Database | SQLite di volume Docker | Cloudflare D1 |
| Penyimpanan video | Disk server, atau bucket S3 (R2, B2, S3, MinIO) | Bucket S3 (R2 paling mudah) |
| Update | `docker compose pull` | Deploy ulang dari repo |

Kalau ragu, pilih **Cloudflare Workers** dengan penyimpanan **R2**: tidak ada server yang harus dirawat, HTTPS otomatis, dan Instagram serta Facebook langsung bisa mengambil video dari R2.

Pilih **Docker** kalau sudah punya server, ingin semua data ada di mesin sendiri, atau ingin menyimpan video di disk tanpa bucket.

## Butuh bantuan

Halaman **Bantuan & API** di dalam Posmed berisi panduan API, CLI, MCP, dan webhook. Panduan per platform (Google, Meta, TikTok) ada di **Pengaturan › Platform**, lengkap dengan redirect URI milik servermu.

Masalah yang belum terjawab bisa dilaporkan di [issue GitHub](https://github.com/posmedhq/posmed/issues). Kalau soal postingan gagal, buka detail video, klik **Detail** di baris akunnya, lalu **Salin detail**, dan sertakan teksnya.
