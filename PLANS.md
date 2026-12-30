# Rencana fase Orins Helpdesk

Setiap fase ditinjau secara terpisah. Implementasi dimulai setelah hasil Discovery disetujui. [Rancangan FASE 0](docs/DISCOVERY.md) dan [keputusan terbuka](docs/OPEN_QUESTIONS.md) menjadi acuan perubahan cakupan.

Implementasi FASE 2 dimulai setelah pemilik proyek menyetujui rencana fase ini.

## Pilihan teknologi

| Komponen | Pilihan dan alasan |
|---|---|
| Framework API | **Fastify** di Node.js dengan TypeScript `strict`. Skema request dan response per route memberi dasar untuk validasi input dan kontrak OpenAPI. Aturan lintas field Void dan otorisasi tetap dijalankan di layanan aplikasi. [Dokumentasi Fastify](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) |
| ORM | **Drizzle ORM** dengan **Drizzle Kit** untuk PostgreSQL. Skema dan kueri bertipe, dengan migrasi SQL yang dapat ditinjau dan disimpan di Git. Pola kueri yang dekat dengan SQL memudahkan peninjauan filter cakupan outlet dan indeks antrean. [Kueri PostgreSQL](https://orm.drizzle.team/docs/get-started-postgresql), [migrasi Drizzle](https://orm.drizzle.team/docs/migrations) |
| Library UI | **React Aria Components** di atas React. Komponen tanpa gaya bawaan memberi dasar untuk navigasi keyboard, pengelolaan fokus, dan field tanggal/jam, dengan tampilan yang dibangun memakai token Material Design 3. Tampilan pemilih jam M3 dan kepatuhan WCAG tetap perlu diverifikasi pada UI proyek. [Styling React Aria](https://react-aria.adobe.com/styling), [DatePicker](https://react-aria.adobe.com/DatePicker), [TimeField](https://react-aria.adobe.com/TimeField) |

## Tahapan

| Fase | Deliverable | Verifikasi utama |
|---|---|---|
| 0 · Discovery | Temuan repo, rancangan arsitektur dan data, kontrak endpoint, matriks role, sitemap, wireframe, risiko, pertanyaan, dan definisi KPI | Tinjau cakupan terhadap prompt dan periksa konsistensi rancangan |
| 1 · MVP | Login outlet dan akun individual office yang disiapkan admin, PIN crew dan SO, master outlet/departemen, kategori IT Office, departemen otomatis, tiket pribadi office, Void/Buka/Tutup Menu, approval SA dan pengganti, routing IT, lampiran privat, draf online, idempotency, komentar, assignment, in-app dan email | E2E crew → SA → IT → SO. E2E office → IT → Selesai → Masalah belum beres → Diproses → Selesai → konfirmasi. Uji penolakan akses tiket dan bukti terhadap karyawan lain, transisi, aturan bukti Void, kondisi khusus GoFood/GrabFood, duplikat, konkurensi, audit, dan approval yang macet. |
| 2 · SLA | Kalender, hari libur, jeda/eskalasi SLA IT, aturan otomasi, duplikat umum, tiket induk-anak, subtugas dan worklog, penggabungan tiket, pembuatan tiket atas nama pelapor, dashboard dasar, PWA dengan draft dan bukti offline | Uji kalender, pause/resume, retry job, p95 pada 100.000 tiket, dan sinkronisasi offline menggunakan idempotency FASE 1. Uji akses dan audit subtugas, worklog, penggabungan, serta pencatatan pelapor dan aktor saat tiket dibuat atas nama pelapor. |
| 3 · Operasional | Katalog, approval, aset dan QR, impor aset dari CSV, preventive maintenance, vendor dan kontrak | Uji tingkatan approval dan ambang biaya, akses aset lintas outlet, validasi data dan pelaporan baris gagal saat impor CSV, satu tiket per jadwal PM, serta identitas pada alur QR |
| 4 · Insight | Knowledge base, dashboard dan laporan lengkap, ekspor CSV/XLSX/PDF, rating | Validasi rumus KPI dengan data acuan, pembatasan ekspor berdasarkan cakupan, rating dan agregasi |
| 5 · ITSM lanjut | Problem, Change, pembuatan tiket dari email masuk, WhatsApp Business API resmi, webhook monitoring | Uji relasi insiden, approval/jadwal/rollback Change, pembuatan tiket dan deduplikasi email masuk, retry notifikasi, serta autentikasi dan deduplikasi webhook |

**Approval transaksi POS masuk FASE 1.** Void Takeaway/Delivery dan Buka/Tutup Menu perlu approval Supervisor Area (SA). GoFood dan GrabFood yang memenuhi kondisi khusus serta ShopeeFood langsung ke tim IT yang dikonfigurasi admin. Pengajuan oleh SA untuk outlet di areanya juga langsung ke IT. Uji penolakan approval dengan alasan, penolakan final oleh IT, serta approval ulang berdasarkan jenis transaksi dan identitas pengirim revisi. Approval katalog dan biaya masuk FASE 3.

- **Identitas** · Pada FASE 1, uji bahwa sesi outlet dan PIN crew tidak memberi akses konfirmasi sebagai SO. Uji satu SO dengan beberapa penugasan outlet, pembatasan outlet sesi dan tiket, serta pencabutan salah satu penugasan. Terapkan tes verifikasi identitas dan PIN pada approval SO di FASE 3 dan rating SO di FASE 4.
- **Office** · Buat data departemen dan kategori sintetis berlabel CONTOH. Siapkan akun karyawan individual melalui Admin sebelum login. Uji pemilihan kategori sesuai lokasi, departemen yang diambil dari akun di server, penolakan akses antarpegawai satu departemen, dan penutupan oleh pelapor.
- **Database** · Gunakan baseline bigint identity hanya untuk database kosong. Pertahankan UUID/kode unik sebagai pengenal API, nomor tiket UNIQUE, FK dan indeks, CHECK lokasi tepat satu, serta FK komposit untuk bukti dan revisi. Uji migrator menolak database lama tanpa merombak data, dan audit tidak bisa dihapus.
- **Menunggu Approval** · Uji konfigurasi jeda dan penerima, pengganti aktif dan lintas area, eskalasi berulang ketika pengganti belum memutuskan atau belum tersedia, retry job, dan penghentian notifikasi setelah keputusan, pembatalan, atau pergantian revisi. Waktu habis tidak pernah menghasilkan approval.
- **Duplikat Void** · Uji pasangan nomor salah/benar, tiket lain berstatus Perlu Perbaikan atau terminal selain Dibatalkan, serta pengecualian tiket yang sedang direvisi. Peringatan lintas cakupan tidak membocorkan detail tiket.
- **Idempotency** · Untuk submit dan kirim ulang, uji retry setelah respons hilang, replay payload yang sama setelah status berubah, konflik key sama dengan payload berbeda, dua permintaan serentak, dan pemisahan cakupan aktor atau outlet. Pastikan hanya satu tiket atau revisi, satu set audit, dan satu set pekerjaan notifikasi yang tercatat. Uji juga revisi bersamaan dengan key berbeda agar versi lama ditolak.
- **Pembatalan dan koreksi** · Uji pembatalan dengan alasan saat Menunggu Approval dan Perlu Perbaikan. Pastikan pekerjaan approval berhenti dan tiket yang sudah Dibatalkan tidak dapat dikirim ulang. Uji bahwa hanya pengembalian IT membuka jalur kirim ulang. Uji laporan belum beres dari Selesai dengan pelaku sah dan alasan wajib, pembatalan jadwal tutup, serta worker lama yang mencoba menutup setelah tiket diselesaikan kembali.

Target server untuk perencanaan adalah 2 vCPU, RAM 8 GB, NVMe 100 GB, dan bandwidth 8 TB. Sebelum rilis, uji restore database dan bukti dari backup harian di luar server serta validasi proyeksi pertumbuhan disk dan retensi bukti. Object storage privat direkomendasikan untuk ditinjau. Keputusan penyimpanan menunggu persetujuan. Lihat [estimasi kapasitas](docs/DISCOVERY.md#estimasi-disk-retensi-bukti-dan-backup), [perbandingan penyimpanan](docs/DISCOVERY.md#pilihan-penyimpanan-bukti-aktif), dan [keputusan terbuka](docs/OPEN_QUESTIONS.md).

Untuk fase implementasi, verifikasi migrasi dan seed dari nol serta migrasi pada database berisi data. Jalankan lint, type check, unit test, integration test, dan build. Ulangi E2E utama setelah tersedia dan lampirkan tangkapan layar layar utama yang sudah tersedia pada lebar 360, 768, dan 1440 px dalam light dan dark. Perbarui README, panduan deploy dan rollback, serta panduan crew saat alur terkait tersedia. Laporan tiap fase memuat hasil, item tertunda, asumsi, dan risiko.
