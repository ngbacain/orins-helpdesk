# Rencana fase Orins Helpdesk

Setiap fase ditinjau secara terpisah. Implementasi dimulai setelah hasil Discovery disetujui. [Rancangan FASE 0](docs/DISCOVERY.md) dan [keputusan terbuka](docs/OPEN_QUESTIONS.md) menjadi acuan perubahan cakupan.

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
| 1 · MVP | Login dan PIN untuk akun outlet bersama, role, master outlet, kategori, tiket, Void, Buka Menu dan Tutup Menu, approval SA, routing IT per subkategori, pengembalian/kirim ulang dan penolakan final, lampiran privat, komentar, assignment, in-app dan email | E2E crew → SA (jika wajib) → IT → SO. Uji pengembalian IT dan kirim ulang, status terminal, alasan wajib, akses lintas outlet/area, aturan bukti dan kondisi khusus Void, serta audit revisi. |
| 2 · SLA | Kalender tim, jeda dan eskalasi, aturan otomasi, duplikat, tiket induk-anak, dashboard dasar, PWA offline | Uji batas jam kerja, hari libur, pause/resume, retry job, dan submit ganda. Uji p95 dengan data 100.000 tiket |
| 3 · Operasional | Katalog, approval, aset dan QR, preventive maintenance, vendor dan kontrak | Uji tingkatan approval dan ambang biaya, akses aset lintas outlet, satu tiket per jadwal PM, serta identitas pada alur QR |
| 4 · Insight | Knowledge base, dashboard dan laporan lengkap, ekspor CSV/XLSX/PDF, rating | Validasi rumus KPI dengan data acuan, pembatasan ekspor berdasarkan cakupan, rating dan agregasi |
| 5 · ITSM lanjut | Problem, Change, WhatsApp Business API resmi, webhook monitoring | Uji relasi insiden, approval/jadwal/rollback Change, retry notifikasi, serta autentikasi dan deduplikasi webhook |

**Approval transaksi POS masuk FASE 1.** Void Takeaway/Delivery dan Buka/Tutup Menu perlu approval Supervisor Area (SA). GoFood dan GrabFood yang memenuhi kondisi khusus serta ShopeeFood langsung ke tim IT yang dikonfigurasi admin. Pengajuan oleh SA untuk outlet di areanya juga langsung ke IT. Uji penolakan approval dengan alasan, penolakan final oleh IT, serta approval ulang berdasarkan jenis transaksi dan identitas pengirim revisi. Approval katalog dan biaya masuk FASE 3.

Uji pembatasan akses Supervisor Outlet (SO) yang login dengan email outlet dan SA yang login dengan email pribadi. Target server untuk perencanaan adalah 2 vCPU, RAM 8 GB, NVMe 100 GB, dan bandwidth 8 TB. Sebelum rilis, uji restore database dan bukti dari backup harian di luar server serta validasi proyeksi pertumbuhan disk dan retensi bukti. Lihat [estimasi kapasitas](docs/DISCOVERY.md#estimasi-disk-retensi-bukti-dan-backup) dan [keputusan terbuka](docs/OPEN_QUESTIONS.md).

Untuk fase implementasi, verifikasi migrasi dan seed dari nol serta migrasi pada database berisi data. Jalankan lint, type check, unit test, integration test, dan build. Ulangi E2E utama setelah tersedia dan lampirkan tangkapan layar layar utama yang sudah tersedia pada lebar 360, 768, dan 1440 px dalam light dan dark. Perbarui README, panduan deploy dan rollback, serta panduan crew saat alur terkait tersedia. Laporan tiap fase memuat hasil, item tertunda, asumsi, dan risiko.
