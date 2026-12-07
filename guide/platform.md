# Batas dan review tiap platform

Setiap platform punya aturan sendiri untuk app pihak ketiga. Posmed memakai jalur resmi API tiap platform, tanpa trik, jadi batasan di bawah berlaku sama untuk semua pemasang. Bagian ini ditulis apa adanya supaya kamu tahu sejak awal apa yang bisa langsung jalan.

## Ringkasan

| Platform | Langsung jalan untuk akun sendiri | Untuk dipakai orang lain atau tanpa batas |
| --- | --- | --- |
| **Facebook Page** | Ya, selama akun Facebook-mu punya peran di app Meta | App Review Meta dan verifikasi bisnis |
| **Instagram** | Ya, akun ditambahkan sebagai penguji di app Meta | App Review Meta dan verifikasi bisnis |
| **YouTube** | Ya, untuk akun yang ditambahkan sebagai test user (maksimal 100) | Verifikasi app Google, lalu audit YouTube API Services untuk kuota lebih besar |
| **TikTok** | Hanya ke akun **private**, privasi Hanya saya | Audit Content Posting API |
| **Threads** | Belum, pengiriman ke Threads belum tersedia di Posmed | |

Kalau Posmed hanya untuk akun milikmu sendiri, Facebook dan Instagram sudah bisa dipakai penuh tanpa review. YouTube juga bisa langsung dipakai lewat test user. TikTok bisa dipakai untuk menyiapkan dan mengunggah, lalu dipublikasikan manual dari aplikasi TikTok sampai app-mu lolos audit.

## YouTube

- **Mode Testing** di OAuth consent screen: hanya email yang didaftarkan sebagai test user (maksimal 100) yang bisa menghubungkan channel, dan koneksi harus diperbarui tiap 7 hari. Posmed mengingatkan sebelum waktunya.
- **Video dari project yang belum diaudit tidak lagi dikunci privat.** Privasi mengikuti pilihan di Posmed.
- **Audit YouTube API Services** lewat formulir Audit and Quota Extension dipakai untuk menaikkan kuota di atas bawaan. Siapkan halaman kebijakan privasi dan ketentuan layanan di domainmu.
- **Supaya bebas dari batas 100 test user dan 7 hari**, publish app di consent screen lalu ajukan verifikasi app ke Google, karena scope `youtube` termasuk sensitif.
- **Jatah unggah** dihitung per project Google, sekitar 100 video per hari dengan kuota bawaan, reset tengah malam waktu Pasifik. Posmed menghitungnya sendiri dan menunda unggahan kalau jatah habis. Angkanya bisa diubah lewat env `POSMED_YOUTUBE_DAILY_UPLOADS` setelah kuotamu dinaikkan Google.
- **Cover custom** hanya terpasang di channel yang sudah verifikasi nomor HP.

## Facebook dan Instagram

Satu app Meta tipe Business dipakai untuk keduanya.

- **Mode Development**: akun yang menghubungkan harus punya peran di app (admin, developer, atau tester), dan akun Instagram harus ditambahkan sebagai Penguji Instagram lalu menerima undangannya. Selain itu semua fitur jalan, termasuk posting publik.
- **Untuk akun orang lain** (klien, anggota tim di luar peran app): ajukan App Review untuk izin `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, dan `instagram_content_publish`, lengkap dengan video demo dan verifikasi bisnis.
- **Akun Instagram harus bertipe Business atau Creator.** Akun yang terhubung ke Facebook Page paling mudah. Akun tanpa Page butuh konfigurasi Unified login yang wajib HTTPS, tokennya berlaku sekitar 60 hari dan Posmed mengingatkan sebelum habis.
- **Video dikirim langsung oleh Posmed** ke Instagram dan Facebook, jadi bucket tidak perlu domain publik. Foto dan cover Instagram diambil Instagram lewat link sementara dari bucket. Kalau file disimpan di disk server, `POSMED_PUBLIC_URL` harus HTTPS dan bisa dibuka dari internet supaya Instagram bisa mengambil foto.

## TikTok

- **Sandbox**: hanya akun yang didaftarkan sebagai target user yang bisa dihubungkan. Mode inbox dari Sandbox tidak sampai ke HP, jadi uji dengan Direct Post.
- **App belum diaudit**: video hanya bisa diposting ke akun yang disetel private, dengan privasi Hanya saya. Setelah tayang, privasinya bisa diubah manual di aplikasi TikTok.
- **Audit Content Posting API** membuka posting publik. Siapkan halaman kebijakan privasi, ketentuan layanan, dan video demo alur di Posmed. Composer Posmed sudah mengikuti aturan tampilan yang dicek saat audit: privasi wajib dipilih sendiri tanpa nilai bawaan, dan izin komentar, duet, serta stitch mati sampai dicentang.
- **Cover** selalu frame pertama video, TikTok tidak menerima gambar cover lewat API.

## Batas video dan foto

Posmed mengecek setiap video sebelum dijadwalkan. Akun yang tidak menerima video itu dilewati dengan alasan yang jelas, akun lain tetap dijadwalkan.

| | Durasi | Ukuran | Catatan |
| --- | --- | --- | --- |
| YouTube Shorts | sampai 3 menit | | |
| Instagram Reels | sampai 15 menit | sampai 1 GB | |
| Instagram Story | sampai 60 detik | sampai 1 GB | Satu video atau satu foto, tanpa caption |
| Facebook | 3 detik sampai 240 menit | sampai 10 GB | Di atas 90 detik dikirim sebagai video Page, tetap tampil sebagai Reel |
| TikTok | sampai 10 menit | sampai 4 GB | |

Semua video: MP4, H.264 atau H.265, audio AAC, vertikal 9:16. Unggahan ke Posmed sampai 5 GB per file. Platform mengompres ulang video ke sekitar 5 Mbps, jadi ekspor 1080p dengan bitrate 8 sampai 10 Mbps sudah cukup dan jauh lebih cepat diunggah.

Foto untuk Instagram dan Facebook: JPEG, rasio 4:5 sampai 1.91:1 untuk Instagram, sampai 8 MB, 1 foto atau carousel 2 sampai 10 foto. Foto di luar rasio Instagram bisa dipotong atau diberi latar polos langsung di composer.
