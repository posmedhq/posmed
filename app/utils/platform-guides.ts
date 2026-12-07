// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Guides for creating each platform's app under Pengaturan › Platform, in two languages. Each step can link to the
// right console page and carry copy-ready values. {REDIRECT} is replaced with this server's redirect URI. The content
// comes from setting up real apps and gets updated when the consoles change.

type Text = { id: string, en: string }
export interface GuideStep {
  text: Text
  link?: { href: string, label: Text }
  copy?: { label: Text, value: string }
}
export interface PlatformGuide {
  minutes: number
  steps: GuideStep[]
  pitfalls: Text[]
}

const OPEN = (place: string): Text => ({ id: `Buka ${place}`, en: `Open ${place}` })
const REDIRECT_COPY = { label: { id: 'Redirect URI', en: 'Redirect URI' }, value: '{REDIRECT}' }

export const PLATFORM_GUIDES: Partial<Record<'google' | 'facebook' | 'instagram' | 'tiktok' | 'threads', PlatformGuide>> = {
  google: {
    minutes: 15,
    steps: [
      { text: { id: 'Buat project baru di Google Cloud Console.', en: 'Create a new project in Google Cloud Console.' }, link: { href: 'https://console.cloud.google.com/projectcreate', label: OPEN('Google Cloud') } },
      { text: { id: 'Aktifkan YouTube Data API v3 untuk project itu.', en: 'Enable YouTube Data API v3 for that project.' }, link: { href: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', label: OPEN('YouTube Data API') } },
      { text: { id: 'Atur OAuth consent screen (Google Auth Platform), tipe External. Selama status Testing, tambahkan email setiap pemilik channel YouTube sebagai test user.', en: 'Set up the OAuth consent screen (Google Auth Platform), type External. While the status is Testing, add the email of every YouTube channel owner as a test user.' }, link: { href: 'https://console.cloud.google.com/auth/overview', label: OPEN('Google Auth Platform') } },
      { text: { id: 'Di Data access, tambahkan dua scope berikut.', en: 'In Data access, add these two scopes.' }, copy: { label: { id: 'Scope', en: 'Scopes' }, value: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly' } },
      { text: { id: 'Di Clients, buat client tipe Web application, lalu isi Authorized redirect URIs dengan redirect URI ini.', en: 'In Clients, create a Web application client, then add this redirect URI under Authorized redirect URIs.' }, link: { href: 'https://console.cloud.google.com/auth/clients', label: OPEN('Clients') }, copy: REDIRECT_COPY },
      { text: { id: 'Salin Client ID dan Client secret ke isian di bawah, lalu Simpan dan tes.', en: 'Copy the Client ID and Client secret into the fields below, then Save and test.' } },
    ],
    pitfalls: [
      { id: 'redirect_uri_mismatch muncul kalau redirect URI tidak sama persis. Harus sama, termasuk http atau https dan tanpa garis miring di akhir. localhost dan 127.0.0.1 dianggap berbeda.', en: 'redirect_uri_mismatch appears when the redirect URI does not match exactly. It must match, including http or https and no trailing slash. localhost and 127.0.0.1 count as different.' },
      { id: 'Akun ditolak saat login biasanya karena selama consent screen berstatus Testing, email pemilik channel harus terdaftar sebagai test user.', en: 'An account rejected at sign-in usually means that while the consent screen is in Testing, the channel owner\'s email must be a test user.' },
      { id: 'Selama status Testing, refresh token berlaku 7 hari, jadi akun perlu dihubungkan ulang tiap minggu sampai app di-publish.', en: 'While in Testing, refresh tokens last 7 days, so accounts need reconnecting weekly until the app is published.' },
      { id: 'Cover custom hanya terpasang di channel yang sudah verifikasi nomor HP.', en: 'Custom covers only work on channels with a verified phone number.' },
    ],
  },
  facebook: {
    minutes: 20,
    steps: [
      { text: { id: 'Buat app tipe Business di Meta for Developers. App yang sama dipakai untuk kartu Facebook dan Instagram.', en: 'Create a Business app in Meta for Developers. The same app is used for the Facebook and Instagram cards.' }, link: { href: 'https://developers.facebook.com/apps/create/', label: OPEN('Meta for Developers') } },
      { text: { id: 'Tambahkan use case Kelola Halaman dan Instagram API, supaya izin Page dan Instagram tersedia di app.', en: 'Add the Manage Pages and Instagram API use cases, so Page and Instagram permissions are available to the app.' } },
      { text: { id: 'Tambahkan Facebook Login for Business. Untuk server https, isi Valid OAuth Redirect URIs dengan redirect URI ini. Redirect http://localhost tidak perlu didaftarkan, Meta mengizinkannya otomatis selama app mode Development.', en: 'Add Facebook Login for Business. For an https server, add this redirect URI under Valid OAuth Redirect URIs. http://localhost redirects need no registration, Meta allows them while the app is in Development mode.' }, copy: REDIRECT_COPY },
      { text: { id: 'Di Facebook Login for Business › Konfigurasi, buat konfigurasi jenis Token akses pengguna dengan lima izin ini saja.', en: 'In Facebook Login for Business › Configurations, create a configuration of type User access token with only these five permissions.' }, copy: { label: { id: 'Izin', en: 'Permissions' }, value: 'pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish' } },
      { text: { id: 'Salin ID Konfigurasi ke Config ID, lalu App ID dan App secret dari Pengaturan aplikasi › Dasar (klik Tampilkan). Isi yang sama di kartu Instagram.', en: 'Copy the Configuration ID into Config ID, then the App ID and App secret from App settings › Basic (click Show). Use the same values on the Instagram card.' } },
      { text: { id: 'Selama app belum lolos App Review, akun Facebook yang menghubungkan harus punya peran di app (Peran aplikasi).', en: 'Until the app passes App Review, the Facebook account that connects must have a role in the app (App roles).' } },
    ],
    pitfalls: [
      { id: 'Daftar izin di halaman use case berbeda dengan di konfigurasi. Yang menentukan hanya isi konfigurasi. Izin yang tidak bisa dihapus di use case, seperti business_management, aman dibiarkan.', en: 'The permission list on use case pages differs from the configuration. Only the configuration counts. Permissions you cannot remove there, like business_management, are fine to leave.' },
      { id: 'Jangan centang izin iklan, komentar, atau pesan. Setiap izin harus dijelaskan saat App Review.', en: 'Do not tick ads, comments, or messages permissions. Every permission must be justified in App Review.' },
      { id: 'Kalau dialog Meta menawarkan Buat Akun Iklan baru, jangan lanjutkan. Batalkan dialognya.', en: 'If the Meta dialog offers Create new ad account, do not continue. Cancel the dialog.' },
      { id: 'Hanya pilih Page yang mau dipakai saat dialog login, jangan centang Page lain.', en: 'Pick only the Pages you want in the sign-in dialog, leave the others unticked.' },
    ],
  },
  instagram: {
    minutes: 10,
    steps: [
      { text: { id: 'Pakai app dan Config ID yang sama dengan kartu Facebook kalau akun Instagram terhubung ke Facebook Page. Ini cara paling mudah.', en: 'Use the same app and Config ID as the Facebook card if the Instagram account is linked to a Facebook Page. This is the easiest way.' } },
      { text: { id: 'Akun Instagram tanpa Page butuh konfigurasi kedua di Instagram API › API setup with Unified login. Hapus centang izin selain instagram_basic dan instagram_content_publish (instagram_manage_messages memang wajib di sana).', en: 'An Instagram account without a Page needs a second configuration in Instagram API › API setup with Unified login. Untick everything except instagram_basic and instagram_content_publish (instagram_manage_messages is required there).' } },
      { text: { id: 'Untuk konfigurasi Unified login, daftarkan redirect URI di URL Pengalihan dan domainnya di Pengaturan aplikasi › Dasar › Domain Aplikasi. Wajib https.', en: 'For the Unified login configuration, register the redirect URI under Redirect URLs and its domain under App settings › Basic › App Domains. https is required.' }, copy: REDIRECT_COPY },
      { text: { id: 'Selama app belum lolos App Review, tambahkan akun Instagram sebagai Penguji Instagram di Peran aplikasi, lalu terima undangannya dari aplikasi Instagram.', en: 'Until the app passes App Review, add the Instagram account as an Instagram Tester in App roles, then accept the invite in the Instagram app.' } },
      { text: { id: 'Akun Instagram harus bertipe Business atau Creator.', en: 'The Instagram account must be Business or Creator.' } },
    ],
    pitfalls: [
      { id: 'Kalau Hubungkan Instagram hanya menawarkan akun yang terhubung ke Page, berarti yang dipakai konfigurasi Facebook. Akun tanpa Page butuh konfigurasi Unified login.', en: 'If Connect Instagram only offers Page-linked accounts, the Facebook configuration is in use. Accounts without a Page need the Unified login configuration.' },
      { id: 'Can\'t load URL setelah login dengan Instagram berarti domain belum terdaftar atau server masih http. Login Instagram tidak bisa dari http://localhost.', en: 'Can\'t load URL after signing in with Instagram means the domain is not registered or the server is still http. Instagram sign-in does not work from http://localhost.' },
      { id: 'Kalau dialog langsung masuk dengan akun Facebook, sesi Facebook masih tersimpan di browser. Ganti akun lewat menu profil di dialog, lalu pilih Lanjutkan dengan Instagram.', en: 'If the dialog signs in with Facebook right away, a Facebook session is still in the browser. Switch accounts from the profile menu in the dialog, then pick Continue with Instagram.' },
      { id: 'Token akun Instagram tanpa Page berlaku sekitar 60 hari. Posmed mengingatkan 7 hari dan 1 hari sebelum perlu dihubungkan ulang.', en: 'Tokens for Instagram accounts without a Page last about 60 days. Posmed reminds you 7 days and 1 day before reconnecting is needed.' },
    ],
  },
  // Not tested for real yet, the Threads adapter isn't built. Update after testing.
  threads: {
    minutes: 10,
    steps: [
      { text: { id: 'Buka app Meta yang sama dengan Facebook atau buat app baru, lalu tambahkan use case Access the Threads API.', en: 'Open the same Meta app as Facebook or create a new one, then add the Access the Threads API use case.' }, link: { href: 'https://developers.facebook.com/apps/', label: OPEN('Meta for Developers') } },
      { text: { id: 'Di Threads API › Settings, salin Threads App ID dan Threads app secret. Keduanya berbeda dari App ID dan App secret Meta.', en: 'In Threads API › Settings, copy the Threads App ID and Threads app secret. Both differ from the Meta App ID and App secret.' } },
      { text: { id: 'Isi Redirect Callback URLs dengan redirect URI ini.', en: 'Add this redirect URI under Redirect Callback URLs.' }, copy: REDIRECT_COPY },
      { text: { id: 'Tambahkan izin berikut.', en: 'Add these permissions.' }, copy: { label: { id: 'Izin', en: 'Permissions' }, value: 'threads_basic, threads_content_publish' } },
      { text: { id: 'Selama app belum lolos App Review, tambahkan akun Threads sebagai Threads Tester di Peran aplikasi, lalu terima undangannya dari pengaturan akun Threads.', en: 'Until the app passes App Review, add the Threads account as a Threads Tester in App roles, then accept the invite from the Threads account settings.' } },
    ],
    pitfalls: [
      { id: 'Threads App ID dan secret berbeda dari App ID dan secret Meta, walau di app yang sama (belum diverifikasi).', en: 'The Threads App ID and secret differ from the Meta App ID and secret, even in the same app (not verified yet).' },
      { id: 'Redirect Threads kemungkinan wajib https, jadi tidak bisa dari http://localhost (belum diverifikasi).', en: 'Threads redirects likely require https, so http://localhost will not work (not verified yet).' },
      { id: 'Undangan Threads Tester harus diterima dari akun Threads sebelum bisa dihubungkan (belum diverifikasi).', en: 'The Threads Tester invite must be accepted from the Threads account before connecting (not verified yet).' },
    ],
  },
  tiktok: {
    minutes: 15,
    steps: [
      { text: { id: 'Buat app baru di TikTok for Developers.', en: 'Create a new app in TikTok for Developers.' }, link: { href: 'https://developers.tiktok.com/apps/', label: OPEN('TikTok for Developers') } },
      { text: { id: 'Tambahkan produk Login Kit dan Content Posting API. Untuk Direct Post, aktifkan juga Direct Post di Content Posting API.', en: 'Add the Login Kit and Content Posting API products. For Direct Post, also enable Direct Post in Content Posting API.' } },
      { text: { id: 'Di Login Kit, isi redirect URI ini. Platform Web wajib https. Untuk uji di komputer sendiri, pakai platform Desktop dengan alamat localhost.', en: 'In Login Kit, add this redirect URI. The Web platform requires https. To test on your own computer, use the Desktop platform with a localhost address.' }, copy: REDIRECT_COPY },
      { text: { id: 'Tambahkan scope berikut. video.publish hanya untuk Direct Post.', en: 'Add these scopes. video.publish is only for Direct Post.' }, copy: { label: { id: 'Scope', en: 'Scopes' }, value: 'user.info.basic, video.upload, video.publish' } },
      { text: { id: 'Salin Client key dan Client secret ke isian di bawah, lalu pilih mode app: Sandbox, belum diaudit, atau sudah diaudit.', en: 'Copy the Client key and Client secret into the fields below, then choose the app mode: Sandbox, not audited, or audited.' } },
    ],
    pitfalls: [
      { id: 'Sebelum app lolos audit Direct Post, video hanya bisa diposting ke akun private dengan privasi Hanya saya.', en: 'Until the app passes the Direct Post audit, videos can only be posted to private accounts with Only me privacy.' },
      { id: 'Di Sandbox, hanya akun yang terdaftar sebagai target user yang bisa dihubungkan.', en: 'In Sandbox, only accounts added as target users can connect.' },
      { id: 'Mode inbox dari Sandbox tidak sampai ke HP. Pakai Direct Post untuk uji.', en: 'Inbox mode from Sandbox does not reach the phone. Use Direct Post for testing.' },
      { id: 'TikTok selalu memakai frame pertama video sebagai cover. Gambar cover tidak bisa dikirim lewat API.', en: 'TikTok always uses the first frame as the cover. Cover images cannot be sent through the API.' },
    ],
  },
}
