# Panduan kerja Orins Helpdesk

- Baca [prompt proyek](PROMPT_CODEX_Orins_Helpdesk_v3.md), [rencana fase](PLANS.md), dan [Discovery](docs/DISCOVERY.md) sebelum mengubah repo.
- Kerjakan satu fase per giliran. Laporkan hasil dan bukti verifikasi, lalu tunggu persetujuan sebelum melanjutkan. Penulisan kode aplikasi dimulai setelah FASE 0 disetujui.
- Struktur saat ini terdiri dari prompt, panduan ini, rencana, dan dokumen desain di `docs/`. Struktur usulan setelah persetujuan adalah `apps/web` (React), `apps/api` (Node.js), `apps/worker` (pemrosesan latar), `packages/contracts` (kontrak bersama), dan `db/migrations` (migrasi PostgreSQL).
- Per FASE 0 belum ada perintah run, lint, type check, test, atau build aplikasi. FASE 1 harus mendokumentasikan perintah yang benar-benar tersedia, setup dari nol, seed CONTOH, deploy, dan rollback di README atau panduan terkait.
- Gunakan TypeScript `strict` pada frontend dan backend, PostgreSQL dengan migrasi berversi, foreign key dan constraint, serta `timestamptz` untuk waktu kejadian. Tampilkan waktu dalam Asia/Jakarta.
- Gunakan UI Bahasa Indonesia dengan string yang siap i18n, token Material Design 3, dan primitive aksesibel. Ikuti spesifikasi aksesibilitas, ukuran layar, dan status UI dalam prompt.
- Terapkan otorisasi server pada query, tindakan, ekspor, dan akses lampiran. Simpan file di luar database dan secrets di environment. Catat tindakan penting di audit append-only.
- Gunakan SA untuk Supervisor Area dan SO untuk Supervisor Outlet. Tim IT yang dikonfigurasi admin menangani pengajuan POS. Terapkan aturan approval dan status per revisi dari bagian 7A prompt.
- Rencanakan backup database dan bukti di luar server. Uji pemulihan dan verifikasi retensi dari rancangan Discovery sebelum rilis.
- Jadikan data bisnis yang belum tersedia sebagai konfigurasi admin. Labeli seed dengan CONTOH dan catat keputusan yang terbuka di [OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md).
- Pada tiap fase implementasi, jalankan lint, type check, unit test, integration test, dan build. Uji alur E2E yang relevan dan laporkan perintah beserta hasilnya. Dokumentasikan tangkapan layar yang diminta untuk UI yang sudah tersedia.
