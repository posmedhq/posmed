# Prinsip desain Posmed

Posmed tampil **bersih dan tenang** di mana pun, dashboard, landing page, email, OG image, sampai slide. Orang membuka Posmed sebentar untuk memastikan jadwalnya aman, lalu pergi. Setiap elemen di layar harus punya alasan untuk ada.

## Cakupan

- **Dashboard Posmed, baik Community Edition maupun Cloud, wajib mengikuti semua aturan di bawah.** Ini tampilan yang dipakai setiap hari, jadi harus paling tenang.
- Landing page di repo `posmed-web` mengikuti aturan ini sejauh masuk akal, sedangkan app CE dan Cloud wajib mengikutinya.

Ini bukan tagline. Tagline Posmed tetap *Sekali unggah, semua tayang.* Dokumen ini mengatur **bagaimana** Posmed tampil, dan berlaku untuk semua orang yang membuat tampilan atas nama Posmed.

## Sepuluh aturan

1. **Satu warna aksen.** Teal `#0b7a6b` hanya untuk yang bisa diklik atau sedang aktif, tombol utama, tautan, menu aktif, fokus. Sisanya abu kehijauan yang netral. Tanpa gradien.
2. **Satu ajakan utama per layar.** Tombol berisi warna aksen hanya satu di tiap bagian. Pilihan lain memakai tombol garis atau tautan.
3. **Ruang kosong itu fitur.** Jarak antar bagian lega, tiap bagian membahas satu hal. Kalau terasa kosong, isi dengan sesuatu yang berguna bagi pembaca, bukan hiasan.
4. **Teks pendek dan jujur.** Kalimat sehari-hari, pakai "kamu". Tanpa jargon pemasaran dan tanpa tanda seru. Tidak memakai titik dua atau titik koma sebagai pemisah, pakai koma atau titik.
5. **Status terlihat dari bentuk.** Berhasil hijau, menunggu oranye, gagal merah, selalu pil berlatar lembut dengan teks tegas. Warna aksen tidak pernah dipakai untuk status.
6. **Ikon garis saja.** Satu set ikon bergaya Lucide, stroke bulat. Tanpa emoji, foto stok, atau ilustrasi 3D. Ilustrasi flat hanya untuk empty state.
7. **Satu font.** Inter dengan fitur `cv11` (huruf a satu tingkat), file sendiri, bukan dari Google Fonts. Paling banyak tiga ukuran di satu bagian. Angka yang berjajar memakai `tabular-nums`.
8. **Gerak seperlunya.** Hanya transisi kecil saat hover, dibuka, atau berpindah status. Tanpa animasi masuk, parallax, atau elemen yang bergerak sendiri. Hormati `prefers-reduced-motion`.
9. **Tidak mengganggu dan jujur.** Tanpa popup, chat bubble, banner promo, hitungan mundur, atau notifikasi palsu. Tanpa angka, testimoni, atau fitur yang belum ada. Fitur yang direncanakan diberi label Segera.
10. **Sama di mana-mana.** Token warna, radius, dan jarak di dashboard, landing page, dan email sama. Nama tokennya juga sama, misalnya `bg-surface`, `text-muted`, `border-line`, `bg-accent-soft`.

## Bentuk

- Radius, chip 5, tombol dan input 8 sampai 10, kartu 12 sampai 14, pil penuh.
- Kartu berlatar `surface`, garis 1 px `line`. Tanpa border warna di sisi kiri.
- Bayangan tipis hanya untuk yang melayang, misalnya menu, modal, dan gambar produk.
- Tema gelap memakai abu netral sendiri, bukan inversi warna terang.

## Sebelum menambah sesuatu ke layar

Tanyakan tiga hal.

1. Apakah pengguna kehilangan sesuatu kalau elemen ini tidak ada?
2. Apakah sudah ada elemen lain yang menyampaikan hal yang sama?
3. Apakah ini menambah warna, ukuran huruf, atau gaya baru yang belum dipakai?

Kalau jawabannya tidak, ya, ya, jangan ditambahkan.

## Di repo ini

- Token warna, radius, dan bayangan ada di `app/assets/css/main.css`, dipetakan ke Tailwind lewat `@theme inline`.
- Komponen dasar ada di `app/components/ui/` (`UiButton`, `UiField`, `UiModal`, dan lainnya). Pakai yang sudah ada sebelum membuat yang baru, dan lihat katalognya di `/dev/ui` saat server dev berjalan.
- Daftar menu ada di `defaults/app/app.config.ts` (layer bawaan dengan prioritas terendah), supaya lapisan Cloud bisa menambah atau menyembunyikan menu tanpa mengubah halaman.
- Template email ada di `server/email/templates.ts`, memakai tabel dan style inline supaya rapi di semua mail client.
