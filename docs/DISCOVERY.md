# FASE 0 · Discovery Orins Helpdesk

## Temuan repository dan cakupan

Folder proyek memiliki Git tanpa commit lokal saat diperiksa. Branch GitHub `main` saat itu hanya berisi file prompt yang identik dengan salinan di Desktop. Tidak ditemukan kode Intranet OrinsCorp, login, master outlet, atau inventaris aset di repo ini. Rancangan berikut mengasumsikan aplikasi baru. Jika Intranet terpisah dikonfirmasi, periksa stack dan kontraknya sebelum FASE 1 agar login dan master resmi dapat dipakai ulang. Jika stack Intranet berbeda dari TypeScript/PostgreSQL, ajukan opsi integrasi atau migrasi untuk diputuskan sebelum implementasi.

Helpdesk menangani laporan dan permintaan IT untuk office serta outlet. SA berarti Supervisor Area dan SO berarti Supervisor Outlet. Void Transaksi, Buka Menu, dan Tutup Menu diproses oleh tim IT yang ditentukan admin per subkategori. Cakupan desain minimal 200 outlet, 1.000 pengguna, dan 100.000 tiket per tahun. Target pengalaman utama adalah crew bisa mengirim insiden sederhana dari HP dalam kurang dari 60 detik.

| Keputusan | Status |
|---|---|
| Server target | 2 vCPU, RAM 8 GB, disk NVMe 100 GB, bandwidth 8 TB. Hosting dan OS belum dikonfirmasi. |
| Login supervisor | Supervisor Outlet memakai email outlet. Supervisor Area memakai email pribadi. Penyedia autentikasi dan metode verifikasi kredensial belum dikonfirmasi. |
| Sumber data outlet | Sumber master outlet dan pemetaan outlet ke area belum dikonfirmasi. |

Lihat [keputusan terbuka](OPEN_QUESTIONS.md) untuk informasi yang diperlukan sebelum menetapkan integrasi dan deploy.

## Arsitektur usulan

- **Web** · React dengan TypeScript `strict`, responsif dan siap PWA. Bahasa Indonesia dengan string i18n, waktu Asia/Jakarta. Gunakan primitive aksesibel dan token CSS M3. Turunkan skema light/dark memakai Material Color Utilities dengan sumber ungu `#5B338A`, pink `#FF009C`, dan kuning `#FFCE00`. Pakai pasangan role `on-*` dan verifikasi kontras WCAG 2.1 AA. Status dan prioritas memakai label dan ikon. Siapkan uji keyboard, screen reader, target sentuh 48 px, dan kontras.
- **API** · Node.js dengan TypeScript `strict` sebagai aplikasi modular. Modul identitas, organisasi, tiket, dan notifikasi membentuk MVP. Kontrak REST/OpenAPI dan validasi server menyertai tiap fase. Tetapkan hak akses saat membentuk query dan saat mengubah data. Terapkan validasi input, proteksi XSS/CSRF, kueri berparameter, rate limit, hash untuk kredensial lokal, lockout, dan kedaluwarsa sesi. Lihat [pilihan framework API, ORM, dan library UI](../PLANS.md#pilihan-teknologi).
- **Identitas** · Usulkan sesi cookie aman dengan akun individual office/IT. Supervisor Outlet login dengan email outlet dan aksesnya dibatasi ke outlet yang ditugaskan dalam areanya. Supervisor Area login dengan email pribadi dan aksesnya dibatasi ke outlet di area yang ditugaskan. Server mengambil cakupan dari penugasan role. Pada akun outlet bersama, pemilihan crew dan verifikasi PIN menghasilkan identitas tindakan yang dibatasi ke outlet. Catat akun sesi dan crew aktual pada audit. QR, ID, dan nomor tiket tetap memerlukan otorisasi server.
- **Data** · PostgreSQL, migrasi berversi dan seed CONTOH, foreign key dan constraint. Simpan waktu sebagai `timestamptz`. Alokasikan nomor per jenis dan bulan Jakarta secara atomik dengan constraint unik. Gunakan pagination cursor dan indeks sesuai filter, antara lain outlet/status/waktu, tim/status/waktu, dan nomor transaksi Void. Uji target p95 daftar tiket <2 detik pada 100.000 tiket dengan cakupan role yang berbeda.
- **Bukti** · Simpan file di penyimpanan privat dan metadata di PostgreSQL. Proses unggah melalui draft atau tiket dengan kuota, validasi ukuran dan tipe berdasarkan isi, dan otorisasi saat dibuka. Thumbnail mewarisi izin file. Kompres foto di perangkat dengan sisi panjang maksimal 1600 px dan tinjau keterbacaan nomor transaksi. Catat akses dan kebijakan retensi sesuai kebutuhan bisnis.
- **Pekerjaan latar** · Gunakan worker dengan outbox transaksional PostgreSQL, retry, deduplikasi, dan log. MVP mencakup in-app dan SMTP. Web push dapat ditambahkan bersama PWA, WhatsApp melalui adapter Business API resmi di FASE 5. Notifikasi menampilkan ringkasan minimal dan tautan terautentikasi. Gunakan antrean yang sama untuk penutupan otomatis, SLA, PM, dan ekspor saat modul tersedia.
- **Offline** · FASE 2 menyimpan draft dan bukti sementara di perangkat, terikat ke crew serta outlet. Setelah koneksi dan identitas aktif pulih, sinkronkan bukti lalu kirim dengan idempotency key yang tetap. Server menolak pemakaian ulang key dengan payload berbeda. Tampilkan status antrean dan retry saat aplikasi dibuka kembali.
- **Deploy** · Usulan topologi adalah HTTPS, web/API, worker, PostgreSQL, dan penyimpanan privat. Gunakan target 2 vCPU dan RAM 8 GB untuk pengujian beban, serta ukur pemakaian disk NVMe 100 GB dan bandwidth 8 TB. Gunakan konfigurasi dari environment dan dokumentasikan `.env.example` saat implementasi.

### Estimasi disk, retensi bukti, dan backup

| Komponen | Estimasi awal · CONTOH |
|---|---|
| Pertumbuhan bukti | Jika 100.000 tiket/tahun rata-rata menyimpan 2 foto × 0,4 MB setelah kompresi, hasilnya 80 GB/tahun. Dengan tambahan 20% untuk revisi dan thumbnail, perkirakan 96 GB/tahun atau 8 GB/bulan. Asumsi rata-rata berlaku untuk seluruh tiket, termasuk tiket tanpa foto. |
| Retensi bukti aktif | Usulan awal 180 hari sejak tiket mencapai status terminal, dengan pengecualian untuk kasus yang perlu dipertahankan. Jika rata-rata tiket aktif 30 hari, jendela penyimpanan sekitar 210 hari atau 55 GB bukti pada laju di atas. Retensi 365 hari setelah status terminal akan memerlukan sekitar 104 GB bukti saja. |
| Kapasitas server | Jika bukti aktif ditempatkan pada NVMe server, anggarkan tambahan 30 GB sebagai CONTOH untuk OS, aplikasi, PostgreSQL, log, dan ruang sementara. Pada skenario 180 hari, total indikatif sekitar 85 GB dari 100 GB, sebelum variasi volume. Ukur ukuran bukti aktual, masa aktif tiket, pertumbuhan database, dan ruang kosong dalam pengujian. |
| Backup di luar server | Backup PostgreSQL dan bukti setiap hari ke penyimpanan privat yang terpisah dari server aplikasi. Usulan retensi backup 30 hari, terpisah dari retensi bukti aktif. Uji restore database beserta bukti serta kecocokan metadata dan file. Hitung kebutuhan kapasitas backup berdasarkan snapshot, perubahan harian, dan overhead penyedia setelah pilihan penyimpanan ditetapkan. |

Retensi mulai dihitung sejak status terminal terakhir. Pengecualian retensi, jadwal penghapusan, tujuan backup, dan RPO/RTO perlu dikonfirmasi. Saat restore, terapkan kembali aturan kedaluwarsa bukti. Riwayat tiket tetap menandai bukti yang telah dihapus sesuai retensi.

## ERD konseptual

```mermaid
erDiagram
    COMPANY ||--o{ BRAND : memiliki
    BRAND ||--o{ AREA : memiliki
    AREA ||--o{ OUTLET : membawahi
    COMPANY ||--o{ DEPARTMENT : memiliki
    ACCOUNT ||--o{ ROLE_ASSIGNMENT : menerima
    ACCOUNT ||--o{ SESSION : membuka
    OUTLET ||--o{ CREW_PROFILE : menaungi
    OUTLET ||--o{ ASSET : menggunakan
    DEPARTMENT ||--o{ ASSET : menggunakan
    ASSET ||--o{ MAINTENANCE_SCHEDULE : memiliki
    VENDOR ||--o{ CONTRACT : menyediakan
    CONTRACT ||--o{ ASSET : mencakup
    CATEGORY ||--o{ SUBCATEGORY : berisi
    SUBCATEGORY ||--o{ FORM_VERSION : mendefinisikan
    SERVICE_ITEM ||--o{ TICKET : dipesan_melalui
    OUTLET ||--o{ TICKET : lokasi
    DEPARTMENT ||--o{ TICKET : lokasi
    ACCOUNT ||--o{ TICKET : melaporkan
    CREW_PROFILE ||--o{ TICKET : melaporkan
    ASSET ||--o{ TICKET : terkait
    TEAM ||--o{ TICKET : menangani
    TEAM ||--o{ BUSINESS_CALENDAR : memakai
    SLA_POLICY ||--o{ SLA_CLOCK : mengatur
    TICKET ||--o{ SLA_CLOCK : mengukur
    TICKET ||--o{ TICKET_LINK : sumber
    TICKET ||--o{ TICKET_LINK : tujuan
    FORM_VERSION ||--o{ TICKET : dipakai
    TICKET ||--o{ POS_REVISION : merekam
    POS_REVISION ||--o{ POS_EVIDENCE : menunjuk
    ATTACHMENT ||--o{ POS_EVIDENCE : dipakai
    TICKET ||--o{ WATCHER : diikuti
    TICKET ||--o{ COMMENT : memiliki
    TICKET ||--o{ ATTACHMENT : memiliki
    TICKET ||--o{ APPROVAL_STEP : memerlukan
    TICKET ||--o{ ACTIVITY_EVENT : merekam
    TICKET ||--o| RATING : menerima
    ACCOUNT ||--o{ NOTIFICATION : menerima
    KNOWLEDGE_ARTICLE }o--o{ SUBCATEGORY : membantu
```

Diagram menunjukkan relasi konseptual. Aset dan tiket memakai outlet atau departemen yang sesuai. Tiket crew memakai akun sesi dan profil crew, sementara profil crew opsional untuk tiket office. Penugasan merekam team dan assignee. Assignment role menyimpan cakupan organisasi atau tim. Watcher tetap harus memiliki hak baca tiket. Approval merekam aturan dan urutan yang berlaku saat tiket diajukan.

Entitas tiket menyimpan jenis, nomor, pelapor dan kontak, sumber, judul/deskripsi, subkategori, lokasi, aset opsional, dampak, urgensi, prioritas, tim, penanggung jawab, status, waktu kejadian serta siklus hidup. Solusi, akar masalah, biaya, dan vendor tersedia sesuai tahap. Event merekam perubahan status, pelaku, dan waktu. `TICKET_LINK` membedakan induk-anak, Problem–Inciden, dan relasi lain. `SLA_CLOCK` menyimpan target respons dan selesai, versi kebijakan, kalender, rentang pause, serta hasil. Pada tiket POS, versi pengajuan menyimpan field yang dikirim dan referensi ke lampiran per slot. Lampiran menyimpan identitas pengunggah, metadata file, dan referensi penyimpanan.

## Workflow dan formulir POS

- **Tiket** · Baru → Ditugaskan → Diproses → Selesai → Ditutup. Status menunggu, Dibatalkan, dan Dibuka Lagi mengikuti transisi dan hak yang eksplisit. Selesai memerlukan solusi. Penutupan otomatis setelah 3 hari tanpa konfirmasi dan reopen maksimal 7 hari setelah penutupan mengikuti keputusan kalender yang dicatat. Simpan peristiwa status dan assignment dalam transaksi yang sama dengan perubahan tiket.
- **Routing dan SLA** · Route kategori + area. Admin menetapkan tim IT tujuan untuk Void, Buka Menu, dan Tutup Menu. FASE 2 menambahkan round-robin atau beban terendah, reassign agent tidak aktif, indikator duplikat outlet/subkategori untuk tiket terbuka, dan propagasi perubahan induk ke anak dengan audit. Atur jam kerja/libur per tim, prioritas dampak × urgensi, pengingat P1 sampai diakui, eskalasi 50/75/100/150%, serta pause pada Menunggu Approval dan Perlu Perbaikan saat menunggu outlet. Override prioritas oleh supervisor IT memerlukan alasan.
- **Void Transaksi** · Isi outlet otomatis, wajibkan PIC, jenis transaksi, detail, serta tanggal dan jam kejadian. Picker memakai waktu Jakarta dengan default sekarang dan menolak masa depan. Pengganti transaksi mewajibkan nomor salah dan pengganti yang berbeda serta dua slot bukti. Batal transaksi dan Hapus menu tersimpan mewajibkan nomor void dan bukti pada slot void. Nomor harus berupa `SM` diikuti angka. Validasi tipe, kepemilikan, dan kelengkapan slot di server serta validasi form di klien. Peringatkan nomor void yang sudah dipakai di tiket yang belum dibatalkan. Peringatan duplikat untuk Void menjadi bagian form MVP.
- **Buka Menu dan Tutup Menu** · Keduanya memakai field yang sama, dengan pilihan Semua penjualan, Online, atau Offline dan detail menu yang akan dibuka atau ditutup. Tampilkan jenis pengajuan pada ringkasan yang bisa disalin. Untuk Void transaksi pengganti, tampilkan dua bukti berdampingan pada layar lebar dan bertumpuk berlabel pada layar sempit.

### Approval dan pemrosesan transaksi POS di FASE 1

| Pengajuan | Jalur sebelum IT | Validasi khusus |
|---|---|---|
| Void Takeaway dan Delivery (offline) | Menunggu approval SA untuk area outlet | Bukti sesuai jenis Void |
| Void GoFood dan GrabFood | Langsung ke IT | Kanal sudah terintegrasi. Hanya untuk kondisi khusus **Tidak dapat driver**, **Hujan**, atau **Lainnya** dengan keterangan wajib. Bukti sesuai jenis Void tetap wajib. |
| Void ShopeeFood | Langsung ke IT | Bukti sesuai jenis Void |
| Buka Menu dan Tutup Menu | Menunggu approval SA untuk area outlet | Kedua pengajuan memakai field yang sama. Detail wajib menyebut menu yang diminta dibuka atau ditutup. |

Pengajuan oleh SA untuk outlet di area tugasnya langsung ke tim IT yang ditetapkan admin. Server mengambil peran dan cakupan area dari penugasan akun serta mencatat pengecualian pada audit. IT baru dapat memproses revisi yang telah memenuhi aturan approval. Pengajuan yang membutuhkan approval terlihat oleh SA dalam areanya dan pelapor yang berhak.

| Aksi | Pelaku dan transisi | Dampak |
|---|---|---|
| Setujui | SA di area outlet · **Menunggu Approval** → **Baru** di antrean tim IT | Approval berlaku untuk revisi aktif. |
| Tolak approval | SA di area outlet · **Menunggu Approval** → **Approval Ditolak** | Alasan wajib ditampilkan ke outlet. Pengajuan berakhir. |
| Kembalikan | Agent tim IT yang menangani · status penanganan aktif → **Perlu Perbaikan** | Alasan wajib. Outlet dapat memperbaiki nomor/bukti Void atau cakupan/detail menu dan mengirim ulang. |
| Tolak | Agent tim IT yang menangani · status penanganan aktif → **Ditolak IT** | Alasan wajib. Status final. |
| Kirim Ulang | Pengaju berwenang · **Perlu Perbaikan** → **Menunggu Approval** atau **Baru** di antrean tim IT sesuai aturan jenis transaksi dan identitas pengirim revisi | Nomor tiket tetap. Server memvalidasi ulang input dan menerbitkan revisi baru. Approval lama tidak berlaku untuk revisi baru. |

Tampilkan alasan di timeline dan kirim pemberitahuan tanpa detail sensitif. Validasi ulang format nomor, kelengkapan dan izin bukti, serta alasan kondisi khusus. Pengecekan duplikat mengabaikan tiket yang sedang diperbaiki. Simpan aktor, waktu, alasan, versi, dan referensi bukti sebelum/sesudah dalam audit. Mutasi status, revisi, audit, dan antrean notifikasi dilakukan secara atomik dengan pemeriksaan versi untuk mencegah tindakan ganda. Aksi Dibuka Lagi berlaku pada tiket Ditutup yang memenuhi aturan umum, sedangkan Approval Ditolak dan Ditolak IT mengakhiri pengajuan.

## Daftar endpoint API usulan

Semua path berawalan `/api/v1`. Daftar memakai pagination dan menerapkan cakupan sebelum menghitung hasil. Operasi perubahan tiket menjalankan validasi, otorisasi, dan audit.

| Fase | Method dan path | Fungsi |
|---|---|---|
| 1 | `POST /auth/login`, `POST /auth/outlet/identify`, `POST /auth/logout`, `GET /me` | Login, identifikasi PIN crew, terminasi sesi, profil dan cakupan |
| 1 | `GET /outlets`, `GET /departments`, `GET /categories`, `GET /subcategories/{id}/form` | Master terotorisasi dan definisi form, termasuk pilihan POS |
| 1 | `POST /ticket-drafts`, `POST /ticket-drafts/{id}/attachments`, `DELETE /ticket-drafts/{id}/attachments/{fileId}` | Sesi unggah draf dan slot bukti sebelum submit. Draf koreksi terikat ke tiket, outlet dan versi yang sedang diperbaiki. |
| 1 | `GET /tickets`, `POST /tickets`, `GET /tickets/{id}`, `PATCH /tickets/{id}` | Daftar, buat, detail, dan pembaruan field yang diizinkan |
| 1 | `POST /tickets/{id}/transitions`, `POST /tickets/{id}/assignments`, `POST /tickets/{id}/priority-overrides` | Ubah status, konfirmasi, reopen, assignment, dan override |
| 1 | `POST /tickets/{id}/pos/reviews`, `POST /tickets/{id}/pos/resubmissions` | IT mengembalikan atau menolak dengan alasan wajib. Pengaju hanya dapat mengirim ulang dari Perlu Perbaikan setelah validasi koreksi. |
| 1 | `GET /approvals?category=pos`, `POST /approvals/{id}/decisions` | Daftar approval transaksi POS per area dan keputusan SA atas revisi aktif. Penolakan wajib disertai alasan. |
| 1 | `GET /tickets/{id}/activity`, `GET /tickets/{id}/comments`, `POST /tickets/{id}/comments`, `POST /tickets/{id}/attachments`, `GET /attachments/{id}/content` | Timeline, komentar, catatan internal, dan akses bukti privat |
| 1 | `POST /tickets/duplicate-check`, `GET /notifications`, `PATCH /notifications/{id}` | Peringatan Void, diperluas ke duplikat umum di FASE 2, dan status baca notifikasi |
| 1–3 | `GET /admin/{resource}`, `POST /admin/{resource}`, `PATCH /admin/{resource}/{id}`, `POST /admin/imports` | Konfigurasi master, user/role, kategori/form, SLA, kalender, template, dan impor CSV sesuai fase. Resource memakai daftar eksplisit. |
| 2 | `GET /tickets/{id}/sla`, `POST /tickets/{id}/acknowledgements`, `POST /tickets/{id}/links`, `POST /push-subscriptions` | Status SLA, pengakuan P1, induk-anak, dan langganan push |
| 2–4 | `GET /reports/overview`, `POST /report-exports`, `GET /report-exports/{id}` | Dashboard dasar dan ekspor laporan sesuai fase |
| 3 | `GET /service-catalog`, `GET /approvals`, `POST /approvals/{id}/decisions`, `GET /assets`, `GET /assets/{id}`, `GET /qr/{token}` | Katalog, perluasan approval untuk katalog dan biaya, aset, dan konteks QR |
| 3 | `GET /maintenance-schedules`, `POST /maintenance-schedules`, `GET /vendors`, `GET /contracts` | PM, vendor, dan kontrak yang bisa dikelola via admin |
| 4 | `GET /knowledge/articles`, `GET /knowledge/suggestions`, `POST /tickets/{id}/rating` | Pencarian KB, saran artikel, dan rating |
| 5 | `POST /tickets/{id}/links`, `GET /changes/{id}/plan`, `PUT /changes/{id}/plan`, `POST /webhooks/monitoring/{source}` | Relasi Problem, rencana Change, dan ingest alert |

Antrean agent memakai `GET /tickets` pada MVP. Kontrak lanjutan untuk filter tersimpan (`GET/POST /saved-views`), aksi massal (`POST /tickets/bulk-actions`), template balasan (`GET /reply-templates`), dan watcher (`POST /tickets/{id}/watchers`) diusulkan untuk FASE 2–3. Mutasi massal memeriksa izin dan status tiap tiket. Payload komentar menandai publik atau internal berdasarkan izin. Webhook monitoring memakai identitas sumber dan ID event untuk deduplikasi.

## Matriks role

| Role | Cakupan tiket | Tindakan yang diizinkan |
|---|---|---|
| Crew/Kasir | Outlet sendiri | Buat, komentar publik, unggah foto, ikuti timeline, perbaiki dan kirim ulang pengajuan POS yang dikembalikan IT |
| Supervisor Outlet (SO) | Outlet yang ditugaskan dalam areanya | Masuk dengan email outlet, lihat dan konfirmasi penyelesaian, beri rating, putuskan approval yang ditugaskan sesuai jenisnya, perbaiki dan kirim ulang pengajuan POS yang dikembalikan IT |
| Supervisor Area (SA) | Outlet di area yang ditugaskan | Masuk dengan email pribadi, pantau dan eskalasi, setujui atau tolak approval POS yang ditugaskan, ajukan atau perbaiki pengajuan yang dikembalikan dalam area itu tanpa approval tambahan |
| Karyawan Office | Tiket yang dilaporkannya | Buat insiden atau permintaan, komentar publik, unggah bukti, konfirmasi sebagai pelapor |
| Agent IT · Ops & Maintenance, Developer | Antrean tim yang ditugaskan | Triage, proses tiket, komentar, catatan internal, solusi, serta kembalikan atau tolak final pengajuan POS di antreannya dengan alasan wajib |
| Supervisor IT | Seluruh tiket tim yang dikelola | Assign dan reassign, pantau eskalasi, override prioritas dengan alasan |
| Manajemen | Semua tiket, baca saja | Dashboard, laporan, ekspor sesuai cakupan |
| Super Admin | Semua | Konfigurasi sistem, master, role, kalender, impor, pengawasan audit |

Lampiran mengikuti izin tiket dan visibilitas komentar terkait. Catatan internal dibatasi kepada petugas yang diberi kewenangan dalam cakupan tiket. Semua unduhan dan ekspor diperiksa melalui API. Keputusan approval membutuhkan assignment eksplisit. Tindakan konfirmasi, pembatalan, dan reopen mengikuti aturan workflow serta hak pemeran terkait.

## Sitemap dan wireframe teks

- **Publik** → Login → Pilih crew dan PIN untuk akun outlet bersama.
- **Pelapor** → Beranda → Buat Tiket → Detail dan timeline. Tautan lain menuju Katalog, Approval sesuai role, dan Knowledge Base.
- **IT** → Antrean → Detail tiket → Aset, PM, Vendor, Problem, dan Change sesuai fase.
- **Supervisor dan manajemen** → Approval sesuai role → Dashboard → Laporan.
- **Super Admin** → Pengguna dan Role, Organisasi, Kategori dan Form, SLA dan Kalender, Notifikasi, Impor, dan Audit.

| Layar | Susunan dan aksi |
|---|---|
| Login | Identitas organisasi, form login email dan pesan validasi. Supervisor Outlet memakai email outlet dan Supervisor Area memakai email pribadi. Untuk alur crew pada akun bersama, pilih crew dari outlet sesi, masukkan PIN, lanjut ke Beranda. |
| Beranda pelapor | App bar dengan identitas outlet/departemen, daftar tiket aktif dan status, akses KB. FAB **Buat Tiket** pada HP. Pindai QR membuka form dengan konteks outlet/aset setelah verifikasi. |
| Buat tiket | Kategori berikon → Foto → satu kalimat keluhan → Kirim. Konteks pelapor dan outlet otomatis. Form POS menampilkan picker tanggal/jam. Buka dan Tutup Menu memakai field yang sama. Pada Void, tampilkan slot bukti sesuai jenis dan alasan khusus untuk GoFood/GrabFood. Setelah submit tampil nomor tiket, status approval bila perlu, atau status antrean offline. |
| Detail tiket | Nomor, prioritas/status berlabel, SLA bila tersedia, timeline, bukti, komentar, lalu tindakan sesuai role. Agent IT melihat Kembalikan dan Tolak serta input alasan wajib. Outlet melihat alasan dan mendapat tombol Kirim Ulang hanya untuk Perlu Perbaikan. Panel agent juga menampilkan assignment, solusi, dan ringkasan POS yang bisa disalin. |
| Antrean agent | Filter tim, area, kategori, status, prioritas. Tabel atau kanban, filter tersimpan, dan aksi massal sesuai fase. Pada layar besar, daftar dan detail berdampingan. |
| Detail aset | Identitas aset, outlet, garansi, biaya, riwayat tiket dan PM, serta aksi lapor masalah dari QR. |
| Approval | Pada FASE 1, SA melihat Void Takeaway/Delivery serta Buka/Tutup Menu yang menunggu keputusan di area tugasnya, dengan bukti jika ada dan riwayat revisi. SA dapat menyetujui atau menolak dengan alasan wajib. Pada FASE 3, layar juga menampilkan level permintaan dan nominal jika relevan. |
| Dashboard | Filter periode, area, outlet, tim, kategori. Kartu KPI, tren, peringkat outlet/aset, dan ekspor sesuai izin. |
| Knowledge Base | Pencarian, kategori, hasil dan artikel. Saran artikel dari judul tiket, dengan alur lapor tetap tersedia. |
| Admin | Navigasi master, tabel, form edit, pratinjau penyesuaian kategori, hasil validasi impor dan audit konfigurasi. |

Pada compact <600 px gunakan navigasi bawah dan FAB. Medium 600–839 dan expanded 840–1199 memakai rail. Large ≥1200 memakai rail diperluas dan list-detail bila sesuai. Tiap layar memiliki skeleton, state kosong, error dengan retry, offline dengan status jelas, dan state tanpa izin. Rancang pengujian pada 360, 768, dan 1440 px dalam dua tema.

## Risiko dan verifikasi

| Risiko | Mitigasi atau cara memverifikasi |
|---|---|
| Identitas crew tertukar pada perangkat bersama | Uji pemilihan crew, penggantian sesi, audit identitas, dan pembatasan draft antarcrew. |
| Tiket, catatan internal, atau bukti POS bocor lintas outlet | Uji daftar, detail, mutasi dan unduhan dengan akun lintas outlet. Uji ekspor memakai cakupan yang sama. |
| Bukti buram, unggah terputus, atau submit terulang | Uji bukti yang bisa dibaca pada HP sasaran dan koneksi lambat. Uji setiap slot, retry, dan idempotency. |
| Approval SA, tindakan IT, atau koreksi outlet menimpa revisi lain | Uji status dan versi saat tindakan serentak, cakupan area SA dan tim IT yang ditugaskan, serta keutuhan riwayat dan alasan. |
| SLA atau laporan berubah karena kalender dan reopen | Versikan kebijakan, simpan event asli, dan uji libur, jeda, P1, dan reopen dengan contoh yang disepakati. |
| Pemberitahuan ganda atau job terlambat | Outbox, deduplikasi, retry dengan batas, dan pemeriksaan keterlambatan antrean. |
| Disk 100 GB bisa terisi oleh bukti transaksi, database, dan log | Ukur volume file dan retensi, uji daftar tiket pada konfigurasi 2 vCPU dan RAM 8 GB, serta uji restore database dan bukti dari backup di luar server. |
| Sumber master OrinsCorp berada di luar repo | Verifikasi akses dan pemilik data sebelum mengunci integrasi dan model identitas. |

Lihat [rencana fase](../PLANS.md), [pertanyaan terbuka](OPEN_QUESTIONS.md), dan [definisi KPI](METRICS.md). Lint, type check, test, dan build aplikasi mulai dapat dijalankan setelah FASE 1 menyediakan toolchain.
