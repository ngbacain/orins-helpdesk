# Rencana fase Orins Helpdesk

Setiap fase ditinjau secara terpisah. Implementasi dimulai setelah hasil Discovery disetujui. [Rancangan FASE 0](docs/DISCOVERY.md) dan [keputusan terbuka](docs/OPEN_QUESTIONS.md) menjadi acuan perubahan cakupan.

| Fase | Deliverable | Verifikasi utama |
|---|---|---|
| 0 · Discovery | Temuan repo, rancangan arsitektur dan data, kontrak endpoint, matriks role, sitemap, wireframe, risiko, pertanyaan, dan definisi KPI | Tinjau cakupan terhadap prompt dan periksa konsistensi rancangan |
| 1 · MVP | Login dan PIN untuk akun outlet bersama, role, master outlet, kategori, buat/kelola tiket, Void dan Buka Menu, lampiran privat, komentar, assignment, in-app dan email | E2E crew → agent → supervisor outlet, penolakan lintas outlet, transisi dan solusi wajib, lampiran privat, seluruh variasi validasi Void |
| 2 · SLA | Kalender tim, jeda dan eskalasi, aturan otomasi, duplikat, tiket induk-anak, dashboard dasar, PWA offline | Uji batas jam kerja, hari libur, pause/resume, retry job, dan submit ganda. Uji p95 dengan data 100.000 tiket |
| 3 · Operasional | Katalog, approval, aset dan QR, preventive maintenance, vendor dan kontrak | Uji tingkatan approval dan ambang biaya, akses aset lintas outlet, satu tiket per jadwal PM, serta identitas pada alur QR |
| 4 · Insight | Knowledge base, dashboard dan laporan lengkap, ekspor CSV/XLSX/PDF, rating | Validasi rumus KPI dengan data acuan, pembatasan ekspor berdasarkan cakupan, rating dan agregasi |
| 5 · ITSM lanjut | Problem, Change, WhatsApp Business API resmi, webhook monitoring | Uji relasi insiden, approval/jadwal/rollback Change, retry notifikasi, serta autentikasi dan deduplikasi webhook |

Untuk fase implementasi, verifikasi migrasi dan seed dari nol serta migrasi pada database berisi data. Jalankan lint, type check, unit test, integration test, dan build. Ulangi E2E utama setelah tersedia dan lampirkan tangkapan layar layar utama yang sudah tersedia pada lebar 360, 768, dan 1440 px dalam light dan dark. Perbarui README, panduan deploy dan rollback, serta panduan crew saat alur terkait tersedia. Laporan tiap fase memuat hasil, item tertunda, asumsi, dan risiko.
