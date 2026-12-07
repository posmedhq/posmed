# Masalah umum pemasangan CE

Catatan bahan untuk panduan lengkap CE (lihat PRD, Panduan lengkap CE). Isinya masalah yang benar-benar ditemui saat memasang dan mengetes Posmed, beserta gejala, penyebab, dan cara mengatasinya. Tambahkan entri baru setiap kali menemukan masalah serupa, lengkap dengan tanggal, karena tampilan dashboard platform sering berubah.

Entri bertanda **(belum diverifikasi)** masih dari ingatan atau dokumentasi, belum dialami langsung.

## Cloudflare Workers

### Halaman menampilkan "Hello world"

- **Gejala:** domain sudah terhubung, tapi yang tampil hanya teks "Hello world".
- **Penyebab:** Worker dibuat dari template bawaan Cloudflare, dan Posmed belum pernah berhasil dideploy ke Worker itu.
- **Solusi:** sambungkan repo lewat Settings › Builds, lalu pastikan build pertama sukses. Lihat log di tab Deployments.
- Ditemui 7 Nov 2026.

### Secret hilang setelah deploy

- **Gejala:** `PASSWORD_PEPPER`, `ENCRYPTION_KEY`, atau `POSMED_PUBLIC_URL` tiba-tiba kosong setelah deploy, dan Posmed membalas "Server belum diatur lengkap".
- **Penyebab:** nilai diisi sebagai **Variable**, bukan **Secret**. Variabel biasa yang tidak tertulis di `wrangler.toml` dihapus setiap `wrangler deploy`. Dashboard juga menyarankan menulisnya di `vars` pada `wrangler.toml`, tapi itu membuat nilai ikut masuk repo.
- **Solusi:** isi ketiganya sebagai tipe **Secret** di Settings › Variables and Secrets. Secret tidak terhapus saat deploy.
- Ditemui 7 Nov 2026. Terulang 8 Nov 2026: variabel uji `POSMED_FAKE_PUBLISH` yang ditambah lewat dashboard hilang saat merge ke `devel` memicu deploy. Jangan merge selama uji yang bergantung pada variabel dashboard masih berjalan.

### Build variable dan runtime variable tertukar

- **Gejala:** deploy gagal dengan `[deploy] POSMED_D1_ID wajib diisi…` padahal variabelnya sudah diisi di dashboard.
- **Penyebab:** `POSMED_D1_ID` diisi di **Runtime variables and secrets**, bukan di build variables. Script deploy hanya membaca build variables.
- **Solusi:** isi `POSMED_D1_ID`, `POSMED_D1_NAME`, dan `POSMED_WORKER_NAME` di Settings › **Builds** › Variables and secrets. Menu Builds ada di sidebar kanan halaman Settings.
- Ditemui 7 Nov 2026.

### `POSMED_D1_ID wajib diisi` saat menjalankan `pnpm deploy:workers` di komputer sendiri

- **Penyebab:** build variable di dashboard hanya terbaca oleh Workers Builds, tidak oleh terminal lokal.
- **Solusi:** jalankan dengan variabel di depan perintah, misalnya `POSMED_D1_ID=<id> POSMED_D1_NAME=<nama> pnpm deploy:workers`, setelah `pnpm build:workers` dan `npx wrangler login`. Kalau deploy otomatis sudah tersambung, langkah ini tidak perlu.
- Ditemui 7 Nov 2026.

### Nama Worker tidak sama dengan `wrangler.toml`

- **Gejala:** build gagal, dan dashboard menampilkan saran mengganti `name` di `wrangler.toml`. Cloudflare bisa membuat PR otomatis ke repo untuk mengubahnya.
- **Penyebab:** Workers Builds mewajibkan nama Worker di dashboard sama dengan `name` di konfigurasi wrangler. `wrangler.toml` Posmed memakai `posmed`.
- **Solusi:** beri nama Worker `posmed`, atau isi build variable `POSMED_WORKER_NAME` dengan nama Worker di dashboard. Jangan merge PR otomatis dari Cloudflare kalau repo itu dipakai bersama.
- Ditemui 7 Nov 2026.

### Build gagal karena branch belum berisi script deploy

- **Gejala:** build dari branch tertentu gagal karena `scripts/deploy-workers.mjs` tidak ditemukan.
- **Penyebab:** Production branch di Settings › Builds menunjuk branch yang belum berisi script itu.
- **Solusi:** arahkan Production branch ke branch yang sudah berisi script, atau merge dulu.
- Ditemui 7 Nov 2026.

### Tidak ada tombol build manual

- **Gejala:** setelah pengaturan Builds diubah, tidak ada build baru, dan tombol Retry hanya membangun ulang commit lama.
- **Solusi:** push commit ke branch produksi. Commit kosong juga cukup: `git commit --allow-empty -m "picu build"`.
- Ditemui 7 Nov 2026.

### Potongan konfigurasi dari `wrangler d1 create`

- **Gejala:** setelah membuat D1, wrangler menyarankan blok `[[d1_databases]]` dengan binding seperti `posmed_staging`.
- **Penyebab:** itu saran umum dari wrangler. Posmed membaca database lewat binding `DB`.
- **Solusi:** jangan tempel blok itu ke `wrangler.toml`. Cukup ambil `database_id` dan nama database untuk `POSMED_D1_ID` dan `POSMED_D1_NAME`.
- Ditemui 7 Nov 2026.

## Kunci dan secret

### Simpan app platform atau penyimpanan gagal, "Server belum diatur lengkap"

- **Gejala:** setup dan login berhasil, tapi menyimpan client secret di Pengaturan › Platform, penyimpanan, atau 2FA gagal. Versi sebelum 7 Nov 2026 hanya menampilkan "Terjadi kesalahan".
- **Penyebab:** `ENCRYPTION_KEY` bukan 32 byte dalam base64, misalnya diisi kata biasa atau hasil `openssl rand -hex 32`. Setup tidak memakai kunci ini, jadi masalahnya baru muncul saat menyimpan secret pertama.
- **Solusi:** buat dengan `openssl rand -base64 32`. Hasilnya 44 karakter dan diakhiri `=`. Kunci hanya boleh diganti selama belum ada data terenkripsi.
- Ditemui 7 Nov 2026.

### `PASSWORD_PEPPER` dan `ENCRYPTION_KEY` tidak boleh berubah

- Kalau pepper diganti setelah ada akun, semua password tidak cocok lagi. Kalau kunci enkripsi diganti, secret 2FA, kredensial penyimpanan, dan token akun sosmed tidak bisa dibuka.
- Simpan keduanya di password manager sejak pertama dibuat.

### Halaman `/setup` terbuka untuk siapa saja

- Sampai akun pertama dibuat, siapa pun yang membuka `/setup` bisa menjadi pemilik. Buat akun pemilik segera setelah deploy pertama berhasil.
- Selama `PASSWORD_PEPPER` belum diisi, `/setup` menolak membuat akun.

### Client secret terlihat di screenshot

- Dialog pembuatan OAuth client di Google menampilkan secret dalam teks biasa. Kalau screenshot dialog itu terkirim ke orang lain atau ke chat, rotasi secret: di Clients pilih client, Add secret, ganti di Posmed, lalu nonaktifkan dan hapus secret lama.
- Ditemui 7 Nov 2026.

## Penyimpanan R2

### Access key dan secret dibuat di mana

- R2 Object Storage › Manage API tokens › Create API token. Pilih Object Read & Write dan batasi ke bucket Posmed saja.
- Halaman hasilnya menampilkan **Token value**, **Access Key ID**, **Secret Access Key**, dan endpoint S3. Posmed hanya memakai Access Key ID dan Secret Access Key, ditambah Account ID dari endpoint `https://<account-id>.r2.cloudflarestorage.com`. Token value tidak dipakai.
- Secret Access Key hanya muncul sekali.
- Ditanyakan 7 Nov 2026.

### Tes tulis-baca gagal di langkah CORS

- **Penyebab:** bucket belum mengizinkan browser dari alamat Posmed mengunggah langsung.
- **Solusi:** salin kebijakan CORS yang ditampilkan Posmed setelah tes, lalu tempel di bucket › Settings › CORS Policy. Tunggu sekitar 30 detik, lalu tes lagi. Kalau bucket yang sama dipakai dari `pnpm dev`, tambahkan `http://localhost:3000` ke `AllowedOrigins`. `ETag` di `ExposeHeaders` wajib untuk upload di atas 100 MB.
- Ditemui 7 Nov 2026.

## Penyimpanan Backblaze B2

### Tes tulis-baca gagal di langkah CORS, padahal CORS sudah diatur di web B2

- **Penyebab:** pengaturan CORS di web B2 (Bucket Settings › CORS Rules) hanya membuka download. Upload dari browser butuh `s3_put`, dan itu hanya bisa diatur lewat B2 CLI atau API.
- **Solusi:** pasang B2 CLI lewat `pipx install b2` (`pip install` biasa ditolak dengan `externally-managed-environment` di Ubuntu dan Debian baru), login dengan `b2 account authorize` memakai key yang punya izin `writeBuckets` (key khusus bucket dengan akses Read and Write sudah cukup), lalu:

  ```bash
  b2 bucket update --cors-rules '[{"corsRuleName":"posmed","allowedOrigins":["https://posmed.contoh.id"],"allowedOperations":["s3_put","s3_get","s3_head"],"allowedHeaders":["content-type"],"exposeHeaders":["ETag"],"maxAgeSeconds":3600}]' nama-bucket allPrivate
  b2 account clear
  ```

  Ganti `allowedOrigins` dengan alamat Posmed-mu dan `nama-bucket` dengan bucket-mu. Bucket tetap Private.
- **Hati-hati:** keluaran `b2 account authorize` menampilkan applicationKey dalam teks biasa. Jangan ditempel ke mana pun. Kalau terlanjur, hapus key itu dan buat baru.
- **Region:** isi Region di Posmed dengan bagian tengah endpoint bucket, misalnya `us-west-004` dari `s3.us-west-004.backblazeb2.com`.
- Ditemui 25 Nov 2026.

## OAuth platform

### Google `redirect_uri_mismatch`

- **Penyebab:** redirect URI yang dikirim Posmed tidak sama persis dengan yang didaftarkan di OAuth client. Posmed memakai `POSMED_PUBLIC_URL` kalau diisi. Kalau tidak, URI mengikuti alamat yang dibuka di browser, jadi `localhost` dan `127.0.0.1` dianggap berbeda.
- **Solusi:** salin redirect URI dari Pengaturan › Platform, lalu daftarkan persis di Authorized redirect URIs. Tes kredensial di Posmed tetap bisa lolos walau URI belum didaftarkan, jadi kesalahan ini baru terlihat saat Hubungkan YouTube.

### Callback ke localhost

- Google mengizinkan `http://localhost` dan `http://127.0.0.1` tanpa https.
- TikTok platform Web wajib https. Platform Desktop boleh `localhost` atau `127.0.0.1` (hasil spike 5 Nov 2026).
- Meta: login Facebook mengizinkan `http://localhost` otomatis selama app mode Development (diverifikasi 9 Nov 2026). Login Instagram (Unified login) wajib https, jadi tidak bisa dari localhost (diverifikasi 9 Nov 2026). Threads wajib https **(belum diverifikasi)**.
- Untuk platform yang wajib https, pakai Cloudflare Tunnel ke `localhost:3000` dan isi `POSMED_PUBLIC_URL` dengan alamat tunnel.

### Hubungkan YouTube gagal dengan pesan lain

- **"Izin mengelola YouTube tidak dicentang":** di halaman izin Google, semua kotak izin harus dicentang.
- **"Akun Google ini belum punya channel YouTube":** buat channel dulu di YouTube.
- **Akun ditolak Google saat login:** selama consent screen berstatus Testing, email pemilik channel harus terdaftar sebagai test user.
- **Akun berubah "Perlu dihubungkan ulang" setelah sekitar 7 hari:** refresh token dari app berstatus Testing berlaku 7 hari menurut dokumentasi Google, dicek langsung setelah 12 Nov 2026. Hubungkan ulang, atau publish app di consent screen.

## App Meta (Facebook dan Instagram)

Semua entri di bagian ini ditemui 9 Nov 2026 saat menyiapkan app Posmed Dev dan menghubungkan akun dari server lokal.

### Ringkasan penyiapan yang benar

- Buat **satu** konfigurasi di Facebook Login for Business › Konfigurasi, jenis **Token akses pengguna**, dengan lima izin: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
- Isi App ID, App secret (Pengaturan aplikasi › Dasar, klik Tampilkan), dan Config ID itu di kartu Facebook dan Instagram di Posmed.
- Akun Instagram yang tidak terhubung ke Page butuh konfigurasi kedua, lihat "Akun Instagram tanpa Page tidak muncul".

### Redirect localhost ditolak di Valid OAuth Redirect URIs

- **Gejala:** saat menambahkan `http://localhost:3000/api/oauth/callback`, Meta menampilkan "Pengalihan http://localhost diizinkan secara otomatis hanya saat dalam mode pengembangan dan tidak perlu ditambahkan di sini".
- **Penyebab:** bukan kesalahan. Login Facebook otomatis mengizinkan localhost selama app mode Development.
- **Solusi:** hapus URI itu dari daftar, lalu simpan. Untuk server sungguhan (https), daftarkan redirect URI dari Pengaturan › Platform.

### Daftar izin di use case berbeda dengan di konfigurasi

- **Gejala:** halaman use case (Kelola Halaman, Instagram API) menampilkan banyak izin, sedangkan konfigurasi hanya berisi sebagian.
- **Penyebab:** halaman use case berisi izin yang **boleh** diminta app. Konfigurasi berisi izin yang **benar-benar** diminta saat Hubungkan. Izin yang dipakai dua use case (misalnya `pages_show_list`) tetap satu izin, hanya tampil di dua halaman.
- **Solusi:** yang menentukan hanya isi konfigurasi. Izin yang tidak bisa dihapus di use case, seperti `business_management` ("Diperlukan untuk kasus penggunaan"), aman dibiarkan selama tidak dicentang di konfigurasi.

### Izin yang tidak perlu

- `instagram_manage_contents` hanya untuk menghapus post lewat API. Posmed tidak menghapus post, jadi tidak perlu. Post uji dihapus manual dari aplikasi Instagram.
- `ads_management`, `ads_read`, `instagram_manage_comments`, `instagram_manage_messages`, dan `instagram_manage_insights` tidak dipakai Posmed. Pengecualian: `ads_read` perlu ditambahkan kalau publish Instagram gagal karena Page dipegang lewat Business Manager **(belum diverifikasi, dari dokumentasi Meta)**.
- Setiap izin di konfigurasi harus dijelaskan saat App Review, jadi jangan menambah izin tanpa alasan.

### Konfigurasi lama hanya punya tombol Hapus

- Konfigurasi bisa diubah lewat tombol **Edit** di daftar konfigurasi. Kalau yang terlihat hanya Hapus, buka bagian atas kartu konfigurasinya.
- Jenis token tidak bisa diubah setelah konfigurasi dibuat. Kalau salah jenis, buat konfigurasi baru.
- Dengan Token akses pengguna, langkah **Aset** dilewati otomatis. Page dan akun Instagram dipilih pengguna di dialog login.

### Akun Instagram tanpa Page tidak muncul saat Hubungkan Instagram

- **Gejala:** Hubungkan Instagram membuka dialog Facebook dan hanya menawarkan akun Instagram yang terhubung ke Page. Akun lain (misalnya akun yang tidak terhubung ke Page mana pun) tidak ada pilihannya.
- **Penyebab:** konfigurasi Facebook Login hanya menjangkau Instagram lewat Page.
- **Solusi:** buat konfigurasi di Instagram API › API setup with Unified login, lalu pakai Config ID-nya di kartu Instagram saja. Kartu Facebook tetap memakai konfigurasi Facebook. Konfigurasi ini memaksa `instagram_manage_messages` (tidak bisa dihapus), hapus centang izin lain yang tidak perlu seperti `instagram_manage_insights`.
- Alternatif: hubungkan akun Instagram ke Page, lalu pakai konfigurasi Facebook.

### Dialog langsung masuk dengan akun Facebook

- **Gejala:** dialog Unified login tidak menawarkan login dengan Instagram, langsung meminta memilih portofolio bisnis dan akun Instagram dari akun Facebook yang sedang login.
- **Penyebab:** sesi login Facebook masih tersimpan di browser.
- **Solusi:** ganti akun lewat menu profil di kanan atas dialog, atau keluar dari Facebook dulu. Di halaman "Login ke fitur bisnis dari Meta", pilih **Lanjutkan dengan Instagram**.
- Akun Instagram yang belum masuk portofolio bisnis tidak muncul di dropdown portofolio. Jangan membuat aset baru dari dialog itu.

### Dialog Meta menawarkan "Buat Akun Iklan baru"

- Kolom Akun Iklan opsional dan Posmed tidak memakai iklan. Jangan biarkan pilihan "Buat Akun Iklan baru", karena itu membuat akun iklan sungguhan atas nama bisnis. Kalau tidak bisa dikosongkan, batalkan dialognya.

### "Can't load URL" setelah login dengan Instagram

- **Gejala:** setelah login Instagram, Meta menampilkan "Can't load URL. The domain of this URL isn't included in the app's domains".
- **Penyebab:** login Instagram tidak punya pengecualian localhost. Domain redirect harus terdaftar dan redirect harus https. Mendaftarkan `http://localhost` di URL Pengalihan Unified login ditolak dengan "Masukkan URL HTTPS yang valid".
- **Solusi:** hubungkan akun Instagram tanpa Page dari server https (staging, atau tunnel https ke `localhost:3000` dengan `POSMED_PUBLIC_URL` diisi alamat tunnel). Daftarkan domainnya di Pengaturan aplikasi › Dasar › Domain Aplikasi, dan redirect URI di URL Pengalihan Unified login.

### Masa berlaku token Facebook dan Instagram

- **Page token** (Facebook Page, dan Instagram yang terhubung ke Page) tidak punya tanggal kedaluwarsa. Token mati hanya kalau pemilik mengganti kata sandi Facebook, mencabut izin app, atau kehilangan akses ke Page.
- **Token pengguna** (Instagram tanpa Page, lewat Unified login) berlaku sekitar 60 hari, dan akses data Meta berakhir 90 hari setelah pengguna terakhir memakai app **(dari dokumentasi Meta, belum dialami)**. Akun seperti ini **harus dihubungkan ulang secara berkala**.
- Posmed mengecek token Facebook dan Instagram seminggu sekali. Token yang mati ditandai "Perlu dihubungkan ulang" dan dikirimi notifikasi.
- Sejak 9 Nov 2026, Akun sosmed menampilkan tanggal "Hubungkan ulang sebelum ...", dan Posmed mengirim pengingat 7 hari dan 1 hari sebelumnya. Akses data Meta (90 hari) juga berlaku untuk Page token: di uji lokal 9 Nov, Page Lakoo POS mendapat tenggat 7 Feb 2027 **(belum diverifikasi apakah Page token benar-benar berhenti setelah tanggal itu)**.

## Akun sosmed

### Tidak menemukan tombol memutuskan akun

- **Gejala:** tidak tahu cara memutus akun sosmed yang sudah terhubung.
- **Penyebab:** tombolnya hanya berupa ikon tempat sampah tanpa tulisan.
- **Solusi:** sejak 7 Nov 2026 tombol itu bertuliskan Putuskan di layar lebar dan punya tooltip. Di HP tetap ikon tempat sampah.
- Ditemui 7 Nov 2026.

## Cek video

### Facebook menolak video di atas 90 detik

- **Gejala:** di Coba unggah video, Facebook ditandai "lebih dari 90 detik" padahal video Facebook bisa lebih panjang.
- **Penyebab:** cek lama menganggap Facebook hanya lewat endpoint Reels, yang memang dibatasi 90 detik.
- **Solusi:** sejak 7 Nov 2026 video di atas 90 detik lolos dengan keterangan "dikirim sebagai video Page". Spike membuktikan jalur itu tetap tampil sebagai Reel.
- Ditemui 7 Nov 2026.

### Video horizontal atau panjang ditolak semua platform

- **Gejala:** video 16:9 atau berdurasi puluhan menit ditandai tidak lolos di semua platform.
- **Penyebab:** v1 hanya untuk video pendek vertikal 9:16 (Shorts, Reels, TikTok). Ini disengaja, bukan bug.
- **Rencana:** video YouTube horizontal biasa dan video biasa di feed Facebook Page ada di backlog v1.1 (PRD, Roadmap produk).
- Ditemui 7 Nov 2026.

## Notifikasi Telegram

Masalah di bawah diperkirakan dari cara kerja Bot API, belum ditemui langsung. Ditulis 7 Nov 2026 saat fitur dibuat.

### Cari chat tidak menemukan apa pun

- **Penyebab:** bot hanya bisa membaca pesan yang dikirim kepadanya. Di grup, bot dengan privacy mode aktif hanya melihat perintah yang diawali `/`.
- **Solusi:** kirim pesan apa saja ke bot dari chat pribadi, atau di grup kirim `/start@namabot`, lalu tekan Cari chat lagi. Untuk channel, jadikan bot admin lalu kirim satu post.

### "Bot ini memakai webhook"

- **Penyebab:** token yang sama sudah dipasang webhook oleh aplikasi lain, sehingga `getUpdates` ditolak Telegram.
- **Solusi:** isi chat ID manual, atau pakai bot khusus untuk Posmed. Pengiriman notifikasi tetap jalan walau bot memakai webhook.

### Pesan tes gagal "chat not found" atau "bot was blocked by the user"

- **Penyebab:** chat ID salah, bot belum pernah di-start di chat pribadi, bot dikeluarkan dari grup, atau diblokir.
- **Solusi:** buka bot di Telegram dan tekan Start, atau tambahkan lagi ke grup, lalu Kirim tes. Posmed tidak mengulang kirim untuk kesalahan ini, statusnya ditampilkan di Pengaturan › Notifikasi.

### Notifikasi tidak terkirim di Docker tanpa link dashboard

- Pesan tetap terkirim, tapi tanpa tautan "Buka di Posmed" kalau `POSMED_PUBLIC_URL` tidak diisi, karena worker tidak tahu alamat dashboard.

## Upload video gagal "Terjadi kesalahan" di Workers dengan bucket B2

- **Gejala:** file sampai di bucket, tapi menyelesaikan upload membalas 500. Log Worker: `[storage] Storage head gagal: HTTP 403`.
- **Penyebab:** B2 menolak permintaan HEAD yang dikirim dari Worker dengan 403, sedangkan GET ke file yang sama dari Worker lolos (206). Dari Node, HEAD juga lolos. Key, bucket, dan izin tidak bermasalah.
- **Solusi:** sejak posmedhq/posmed#48 info file diambil lewat GET 1 byte (ukuran dari `Content-Range`), HEAD tidak dipakai lagi. Perbarui ke versi itu atau lebih baru.
- **Cara melacak masalah bucket lain:** buka Observability Worker, cari `[storage]`. Pesannya memuat status HTTP dan kode error dari bucket.
- **Tanggal:** 25 Nov 2026.
