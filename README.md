# Orins Helpdesk

Helpdesk IT untuk kantor dan outlet Martabak Pizza Orins. FASE 1 mencakup tiket dan pengajuan POS online, approval SA, bukti privat, alur IT, dan konfirmasi SO.

- [Prompt proyek](PROMPT_CODEX_Orins_Helpdesk_v3.md) memuat spesifikasi awal.
- [Discovery](docs/DISCOVERY.md) memuat arsitektur, ERD, API, workflow, dan wireframe.
- [Rencana fase](PLANS.md) memuat pilihan teknologi, cakupan tiap fase, dan rencana pengujian.
- [Keputusan terbuka](docs/OPEN_QUESTIONS.md) memuat rancangan sementara yang dipakai dan keputusan operasional yang masih perlu dikonfirmasi.
- [Definisi KPI](docs/METRICS.md) dan [panduan kerja repo](AGENTS.md) menjadi acuan pelaporan dan kontribusi.

## Menjalankan development

1. Gunakan Node.js 24 atau lebih baru, jalankan `npm ci`, lalu salin `.env.example` ke `.env`. Simpan nilai sensitif hanya di environment lokal.
2. Siapkan PostgreSQL kosong dengan `DATABASE_URL`. Untuk percobaan satu proses tanpa server eksternal, atur `EMBEDDED_PG_DIRECTORY=data/dev-baru` dan biarkan `DATABASE_URL` kosong. Baseline bigint ada di `db/migrations/current/`. Migrator akan menolak database versi lama dan skema yang sudah berisi tabel saat baseline belum tercatat. Jangan jalankan dua proses pada direktori PostgreSQL tertanam yang sama.
3. Jalankan `npm run db:migrate`. Isi `SEED_PASSWORD` (minimal 12 karakter) dan dua PIN numerik berbeda melalui environment lokal, lalu jalankan `npm run db:seed`. Seed sintetis menggunakan domain `contoh.invalid`, misalnya `outlet-a@contoh.invalid`, `sa-a@contoh.invalid`, `it-supervisor@contoh.invalid`, `agent@contoh.invalid`, dan `admin@contoh.invalid`.
4. Jalankan `npm run dev` dan `npm run dev:web` di terminal terpisah. Buka URL Vite yang ditampilkan. Alternatifnya, jalankan `npm run build` lalu `npm start` untuk menyajikan hasil build dan API dari server yang sama.
5. Jalankan `npm run worker` sebagai proses terpisah dengan koneksi PostgreSQL eksternal untuk pengingat, tutup otomatis, dan SMTP. Jika SMTP belum disetel, notifikasi in-app tetap tersedia dan pekerjaan email tetap di antrean.

Crew login dengan akun outlet, pilih profil crew, lalu masukkan PIN crew. Dari **Buat tiket**, pilih kategori, unggah bukti bila diperlukan, isi formulir, dan kirim. Pengajuan POS yang wajib approval akan terlihat oleh SA yang ditugaskan sebelum Supervisor IT menugaskannya ke agent. Verifikasi identitas dan PIN SO diperlukan untuk konfirmasi selesai dan pelaporan masalah belum beres pada tiket outlet.

Lihat [panduan singkat crew outlet](docs/PANDUAN_CREW_OUTLET.md).

Untuk mencoba alur office, masuk sebagai admin. Gunakan master departemen seed `office` (CONTOH Office) atau buat departemen sintetis lewat **Admin → departments**. Lewat **Admin → accounts**, buat akun dengan role `office`, `departmentId` yang sesuai, email contoh, nama berlabel **CONTOH**, dan password individual yang dihasilkan untuk pengujian. Seed tidak membuat akun karyawan office. Setelah login, karyawan dapat memilih kategori office, melihat departemen yang terisi otomatis, dan mengonfirmasi atau mengembalikan solusi tiketnya sendiri.

## Pratinjau Glass dengan data lokal yang sama

Saat API Orins sudah berjalan di `http://127.0.0.1:3100`, jalankan `npm run build` lalu `npm run preview:glass` dari branch `ui/glass`. Buka [Glass lokal](http://127.0.0.1:3101/) dan masuk dengan akun lokal yang biasa dipakai. Pratinjau menyajikan build Glass dan meneruskan permintaan API ke proses pada port 3100, sehingga memakai data yang sama. Jika tampilan berubah, ulangi build sebelum membuka pratinjau. Mode ini khusus untuk loopback lokal.

## Verifikasi

```text
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:e2e
```

Unit test memeriksa aturan domain. Integrasi dan E2E menyiapkan PostgreSQL tertanam kosong, migrasi, dan seed sintetis sendiri. Untuk E2E, gunakan Chromium Playwright (`npx playwright install chromium`) atau set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` ke Chromium/Chrome yang terpasang. Playwright menyimpan cuplikan di `test-results/`.

## Deploy dan pemulihan

- Gunakan PostgreSQL eksternal dan `NODE_ENV=production`. Setelah build, jalankan `node --env-file-if-exists=.env dist/server/db/cli.js migrate` sebagai langkah rilis terpisah. Untuk database baru, jalankan CLI yang sama dengan argumen `bootstrap` dan kredensial bootstrap dari pengelola secret. Hapus variabel bootstrap dari lingkungan proses setelah dipakai.
- Sajikan web dan API pada origin HTTPS yang sama. Atur `PUBLIC_ORIGIN` ke URL publik HTTPS dan `TRUSTED_PROXY_ADDRESSES` hanya ke alamat proxy yang memang menghadap langsung ke API. Kosongkan daftar saat koneksi langsung. Pada systemd, jalankan API dan worker sebagai unit terpisah dengan `Restart=on-failure` dan `RestartSec=5s`. `ExecStart` API menjalankan `node --env-file-if-exists=.env dist/server/apps/api/main.js`. Worker memakai perintah yang sama dengan `dist/server/apps/worker/main.js`. Atur SMTP di worker. Pool PostgreSQL menyambung ulang setelah koneksi idle terputus dan worker mengulangi siklus berikutnya.
- Produksi memakai `STORAGE_DRIVER=local` secara eksplisit. Atur `UPLOAD_DIRECTORY` absolut ke direktori privat di luar web root dan `OFFSITE_BACKUP_DIRECTORY` absolut ke mount penyimpanan di luar server. Akses bukti tetap melalui API. Adapter S3 tersedia jika keputusan produksi berubah. Kontrak route tersedia pada `/api/v1/openapi.json`.
- Atur master, cakupan SA/SO dan IT, routing kategori, serta kebijakan approval dan workflow melalui Admin. Pengaturan contoh 30/60/120 menit dan interval berulang 120 menit dapat diganti. SMTP, tim pemroses, dan pilihan penyimpanan produksi memerlukan konfigurasi operasional.
- Sebelum migrasi produksi, ambil backup database dan bukti di luar server dan uji restore pada lingkungan terpisah. Untuk rollback skema, hentikan API dan worker, pulihkan snapshot database serta bukti yang selaras, lalu jalankan versi aplikasi yang cocok dengan snapshot. Periksa hak akses, alur tiket, dan antrean sebelum membuka trafik. Jaga catatan transaksi yang perlu direkonsiliasi sejak snapshot.
- Draft kedaluwarsa dibersihkan worker. Setelah kebijakan bukti disetujui, set `PURGE_EXPIRED_EVIDENCE=true` untuk menerapkan retensi tiket terminal. Admin dapat menahan penghapusan tiket tertentu melalui `PUT /api/v1/admin/tickets/{id}/evidence-hold` dengan `hold` dan `reason`. Periksa lifecycle backup terpisah sebelum mengaktifkannya.

Untuk backup harian, pasang `pg_dump` yang kompatibel dengan PostgreSQL server. Buat penanda `.orins-offsite` **pada mount eksternal yang sudah diverifikasi**. Jadwalkan `npm run backup:local` dengan timer produksi, misalnya systemd `OnCalendar=daily` dan `RequiresMountsFor=` menunjuk mount eksternal. Jalankan dalam jendela maintenance dengan API dan worker dihentikan agar dump dan salinan bukti menggambarkan keadaan yang sama, lalu hidupkan keduanya kembali meski backup gagal. Pantau exit code dan keberadaan direktori hasil `orins-*`. Direktori `.orins-incomplete-*` adalah pekerjaan gagal atau belum selesai. Uji restore di lingkungan terpisah.

Untuk integrasi native, jalankan `npm run test:integration` dengan `DATABASE_URL` menuju **cluster PostgreSQL pengujian** yang mengizinkan CREATE DATABASE. Fixture membuat dan menghapus database bernama acak yang dibuatnya sendiri. Untuk benar-benar me-restart cluster pengujian, jalankan khusus `npx vitest run tests/integration/pool-recovery.test.ts` dengan `ORINS_TEST_PG_CTL` dan `ORINS_TEST_PGDATA` menuju cluster pengujian terisolasi.
