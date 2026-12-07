# Update dan backup

## Update

Setiap versi menjalankan migrasi database sendiri saat menyala, jadi update cukup mengganti kode. Baca catatan rilis dulu untuk perubahan yang perlu perhatian.

**Docker**

```bash
docker compose pull
docker compose up -d
```

Untuk mengunci versi, isi `POSMED_VERSION=1.2.3` di `.env`. Tanpa itu, `latest` dipakai.

**Cloudflare Workers dari tombol Deploy atau fork**

Tarik perubahan dari repo resmi ke repo salinanmu (di GitHub: Sync fork). Workers Builds akan build, menjalankan migrasi D1, lalu deploy otomatis.

**Cloudflare Workers manual**

```bash
git pull
pnpm install
pnpm build:workers
POSMED_D1_ID=<database_id> pnpm deploy:workers
```

## Backup

Yang perlu di-backup:

| | Docker | Cloudflare Workers |
| --- | --- | --- |
| Database | `posmed.db` di volume `posmed-data` | D1 |
| Rahasia | `.posmed-secrets` di volume yang sama | `PASSWORD_PEPPER` dan `ENCRYPTION_KEY` yang kamu simpan saat memasang |
| Video | Folder `media` di volume, atau bucket | Bucket |

**Rahasia sama pentingnya dengan database.** Database tanpa `PASSWORD_PEPPER` membuat semua password tidak cocok, dan tanpa `ENCRYPTION_KEY` token akun sosmed tidak bisa dibaca, jadi semua akun harus dihubungkan ulang.

**Docker**, salin volume ke file arsip (Posmed sebaiknya dihentikan sebentar supaya database tidak sedang ditulis):

```bash
docker compose stop
docker run --rm -v posmed_posmed-data:/data -v "$PWD":/backup alpine tar czf /backup/posmed-$(date +%F).tar.gz -C /data .
docker compose start
```

Nama volume biasanya `<nama-folder>_posmed-data`, cek dengan `docker volume ls`. Video di bucket dibackup lewat fitur bucket itu sendiri, misalnya versioning atau replikasi.

**Cloudflare Workers**, D1 punya Time Travel untuk kembali ke titik mana pun dalam 30 hari terakhir. Untuk salinan di luar Cloudflare:

```bash
npx wrangler d1 export posmed --remote --output posmed-$(date +%F).sql
```

## Memulihkan

**Docker**: hentikan Posmed, kosongkan volume, ekstrak arsip ke volume, lalu jalankan lagi.

```bash
docker compose down
docker run --rm -v posmed_posmed-data:/data -v "$PWD":/backup alpine sh -c "rm -rf /data/* /data/.posmed-secrets && tar xzf /backup/posmed-2026-11-10.tar.gz -C /data"
docker compose up -d
```

**Cloudflare Workers**: pakai `npx wrangler d1 time-travel restore posmed --timestamp <waktu>`, atau impor file ekspor ke database D1 baru dengan `npx wrangler d1 execute`.
