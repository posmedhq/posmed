# Batasan tiap platform

Ringkasan batasan yang perlu diketahui saat memakai atau mengembangkan Posmed, per 7 Des 2026. Angka diambil dari kode
(`server/media/mp4.ts`, adapter di `server/publishing/`) dan hasil uji di `docs/spikes.md`. Batasan platform bisa
berubah, jadi cek ulang sumber di `spikes.md` sebelum mengandalkan angka yang mepet.

## Ringkas

| | YouTube Shorts | TikTok | Instagram Reels | Facebook Reels |
| --- | --- | --- | --- | --- |
| Durasi | Maks 3 menit | Maks 10 menit di Posmed, batas akun dari `creator_info` (akun uji 60 menit) | Maks 15 menit | Min 3 detik. Di atas 90 detik dikirim sebagai video Page, tetap tampil sebagai Reels |
| Posting per hari | Sekitar 100 upload per hari untuk **semua** pengguna Cloud, reset 00:00 Pacific (15:00 atau 14:00 WIB) | Sekitar 15 Direct Post per akun per hari, dibagi semua app | 100 post per akun per 24 jam | 30 Reels per Page per 24 jam |
| Jadwal | Dijadwalkan di YouTube (`publishAt`) | Tidak ada jadwal di API. Posmed mengirim tepat di jam tayang | Tidak ada jadwal di API. Posmed mulai upload 30 menit sebelumnya, lalu publish tepat di jam tayang | Dijadwalkan di Facebook kalau jadwal masih 15 menit atau lebih |
| Cover custom | Bisa, kalau channel sudah verifikasi HP | **Tidak bisa** lewat API. Frame pertama jadi cover, bisa diganti manual di TikTok setelah tayang | Bisa | Bisa |
| Caption | Judul maks 100 karakter | Maks 2.200 karakter | Maks 2.200 karakter | Maks 5.000 karakter |
| Foto | Tidak | Tidak di Posmed | Feed, carousel sampai 10 foto, Story | Foto dan carousel |

## YouTube

- **Kuota bersama.** Satu project Google untuk semua pengguna Cloud. Satu upload sekitar 100 unit dari 10.000 unit per
  hari, jadi sekitar 100 upload per hari. Cover memakai 50 unit lagi. Kalau habis, upload tidak gagal, tapi ditunda
  sampai reset. Kenaikan kuota lewat audit YouTube API (lihat `docs/pengajuan-google.md` bagian Riwayat).
- **Batas per paket Cloud** di atas kuota itu: Gratis 1, Kreator 10, Agensi 30 upload per hari (bisa diubah di console
  Paket).
- **Cover custom butuh channel terverifikasi HP.** Kalau ditolak, video tetap tayang dengan peringatan. Satu nomor HP
  hanya bisa memverifikasi 2 channel per tahun (pengalaman pemilik, belum dicek ke dokumen Google).
- **Link di deskripsi** bisa diblokir di channel yang belum terverifikasi.
- **Data YouTube** di Posmed dihapus maksimal 7 hari setelah akses dicabut, dan disegarkan paling lambat 30 hari
  (kebijakan Google, `server/publishing/youtube-data.ts`).

## TikTok

- **Sebelum audit Direct Post:** semua video tayang **Only me**, akun harus private, dan maksimal 5 pengguna posting
  per 24 jam untuk seluruh app. Setelah audit, privasi bebas dan batas kreator aktif ditentukan dari isian formulir
  audit.
- **Sekitar 15 post per akun per hari**, dibagi dengan semua app lain yang dipakai akun itu.
- **Cover tidak bisa dikirim.** API hanya punya `video_cover_timestamp_ms` (pilih frame dari video), dan saat diuji di
  Sandbox nilainya diabaikan TikTok. Cover bisa diganti manual di aplikasi atau TikTok Studio setelah tayang.
- **Status Published datang belakangan.** Video bisa sudah terlihat di profil beberapa menit sebelum API melaporkan
  `PUBLISH_COMPLETE`. Posmed mengecek tiap 30 detik, maksimal 20 menit.
- **Pengaturan dari akun ikut berlaku.** Kalau Duet, Stitch, atau komentar dimatikan di akun, pilihan itu abu-abu di
  panel. Durasi maksimal juga dari akun.
- **Konten bermerek tidak bisa Only me.**
- **Upload:** TikTok mengambil video dari URL `app.posmed.id` (PULL_FROM_URL). Kalau domain belum terverifikasi di
  portal TikTok, Posmed otomatis mengunggah sendiri (FILE_UPLOAD).
- **Di Cloud** sekarang hanya untuk tester sampai app review dan audit lolos.

## Instagram

- **100 post per akun per 24 jam** (dibaca dari `content_publishing_limit`). Kalau habis, ditunda dan dicek lagi tiap
  jam.
- **Video dan cover diambil Instagram dari URL publik.** CE di disk lokal tanpa URL publik tidak bisa memasang cover
  (video tetap tayang dengan peringatan).
- **Foto** harus dalam rasio yang diterima Instagram, maks 8 MB, carousel sampai 10 foto.
- **Butuh akun profesional** (Creator atau Business).
- **Di Cloud** menunggu App Review Meta.

## Facebook

- **30 Reels per Page per 24 jam** (Meta meminta app menghitung sendiri, termasuk yang terjadwal).
- **Durasi Reels 3 sampai 90 detik** di endpoint Reels. Video lebih panjang dikirim lewat endpoint video Page dan tetap
  tampil sebagai Reels (diuji dengan video 2 menit).
- **Jadwal di Facebook** butuh minimal 10 menit ke depan. Posmed memakai 15 menit. Kalau lebih dekat, Posmed menunggu
  lalu langsung publish.
- **Hanya Page**, bukan profil pribadi.
- **Di Cloud** menunggu App Review Meta.

## Threads

Belum dibuka. Dari uji: 250 post per profil per 24 jam, video maks 5 menit dan 1 GB.

## Batasan Posmed sendiri

- **Upload video** maks 5 GB per file. Ukuran per paket Cloud diatur di console Paket.
- **Cover** maks 2 MB setelah dikompres di browser.
- **Format video** MP4. MP4 fragmented ditolak dengan alasan, karena durasinya tidak bisa dibaca dengan aman.
- **Satu akun sosmed hanya bisa terhubung ke satu tim** di seluruh Cloud.
