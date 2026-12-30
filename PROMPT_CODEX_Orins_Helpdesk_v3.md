# PROMPT CODEX: Orins Helpdesk (Ticketing IT untuk Office dan Outlet)

## 0. Peran dan cara kerja
Kamu adalah lead engineer sekaligus product designer. Bangun sistem helpdesk dan ticketing **khusus pelaporan ke tim IT**, sekelas ManageEngine ServiceDesk Plus untuk Martabak Pizza Orins, brand F&B dengan kantor pusat dan banyak outlet.

**Stack wajib:** TypeScript (frontend dan backend, mode `strict`) dan database PostgreSQL.

Aturan kerja:
1. Jangan menulis kode sebelum FASE 0 selesai dan saya setujui.
2. Kerjakan satu fase per giliran. Berhenti, laporkan hasil, tunggu persetujuan.
3. Jangan mengarang. Kalau data bisnis belum ada (nama outlet, jam SLA, approver), buat sebagai konfigurasi yang bisa diubah admin, isi dengan data contoh berlabel `CONTOH`, lalu catat di `docs/OPEN_QUESTIONS.md`.
4. Jangan menyatakan "selesai" tanpa bukti: tampilkan perintah test, lint, build yang dijalankan beserta hasilnya.
5. Buat `AGENTS.md` berisi struktur repo, cara run/test/build, konvensi, dan larangan. Simpan rencana di `PLANS.md`.

## 1. Tujuan
- Satu pintu untuk semua laporan dan permintaan IT dari outlet dan office.
- Setiap tiket punya pemilik, prioritas, batas waktu, dan riwayat.
- Crew outlet bisa membuat tiket dari HP dalam waktu kurang dari 60 detik.
- Manajemen bisa melihat outlet, perangkat IT, dan kategori yang paling sering bermasalah.

Bukan tujuan versi ini: sistem POS, payroll, inventory/akuntansi, chat internal, dan pelaporan non-IT (maintenance bangunan/peralatan produksi, GA, supply, QC, HR, Finance, Marketing).

## 2. FASE 0: Discovery (wajib)
1. Periksa repository. Jika ini Web Intranet OrinsCorp yang sudah ada, jadikan helpdesk sebagai modul baru: pakai ulang login, data outlet, dan asset inventory yang ada. Jangan membuat sistem paralel dan jangan merusak modul lain. Jika stack atau database yang ada bukan TypeScript dan PostgreSQL, jelaskan konfliknya beserta opsi migrasi atau integrasi, lalu tunggu keputusan saya.
2. Jika repository kosong, usulkan React + backend Node, semuanya TypeScript, dengan PostgreSQL. Tanyakan dulu spesifikasi server target.
3. Serahkan: ringkasan temuan, arsitektur, ERD, daftar endpoint API, matriks role, sitemap, wireframe teks untuk layar utama, rencana fase, risiko, dan daftar pertanyaan.

## 3. Skala desain
- Minimal 200 outlet, 1.000 user, 100.000 tiket per tahun.
- Area outlet: Jabodetabek, Bandung, Semarang, Surabaya (bisa ditambah).
- Hierarki: Perusahaan > Brand > Area/Kota > Outlet. Office: Perusahaan > Departemen.
- Zona waktu Asia/Jakarta. UI Bahasa Indonesia, string disiapkan untuk i18n.

## 4. Role dan hak akses
SA adalah Supervisor Area. SO adalah Supervisor Outlet.

| Role | Cakupan lihat | Aksi utama |
|---|---|---|
| Crew/Kasir | Tiket outletnya | Buat tiket, komentar, unggah foto |
| Supervisor Outlet (SO) | Tiket outletnya | Konfirmasi selesai, beri rating, approve permintaan outlet sesuai jenisnya |
| Supervisor Area (SA) | Outlet di areanya | Monitor, ajukan tiket, putuskan approval transaksi POS yang diwajibkan, eskalasi |
| Karyawan Office | Tiket miliknya | Buat tiket dan permintaan |
| Agent IT (Ops & Maintenance, Developer) | Antrean timnya | Triage, kerjakan, catatan internal, kembalikan atau tolak pengajuan POS |
| Supervisor IT | Seluruh tiket tim | Assign, override prioritas (wajib alasan) |
| Manajemen | Semua, read-only | Dashboard dan laporan |
| Super Admin | Semua | Konfigurasi |

Hak akses ditegakkan di server pada setiap query dan file, bukan hanya disembunyikan di UI.

Pada FASE 1, admin membuat akun individual office dan mengaitkannya ke master departemen. Departemen diambil otomatis dari akun oleh server. Karyawan office hanya dapat melihat tiket, lampiran, dan riwayat miliknya. Gunakan data berlabel CONTOH untuk demonstrasi.

Ikuti sistem login yang ada. Login email outlet memberi konteks outlet. Crew memilih identitas dan memakai PIN sendiri. Untuk konfirmasi selesai, laporan masalah belum beres, rating, dan keputusan approval SO sesuai fase, server wajib memverifikasi identitas SO, PIN pribadi, dan penugasan aktif pada outlet tiket. SA memakai email pribadi dengan cakupan sesuai penugasan. Penggunaan kredensial email yang sama oleh SO dan crew masih perlu dikonfirmasi.

## 5. Jenis tiket
- **Insiden**: sesuatu rusak atau terganggu.
- **Permintaan Layanan**: minta barang, akses, atau jasa (lewat katalog, bisa butuh approval).
- **Problem**: akar masalah dari insiden berulang (tautkan banyak insiden).
- **Change**: perubahan terencana dengan risiko, jadwal, approval, dan rencana rollback.
- **Preventive Maintenance**: jadwal berkala yang membuat tiket otomatis.

## 6. Kategori awal (Kategori > Subkategori, bisa diubah admin)
- **Transaksi POS**: Void Transaksi, Buka Menu, dan Tutup Menu diproses tim IT yang ditetapkan admin. Catat tim tujuan yang perlu dikonfirmasi di `docs/OPEN_QUESTIONS.md`. Lihat bagian 7A.
- **IT Outlet**: POS/kasir, printer struk, QRIS/EDC, internet, Wi-Fi, tablet order online (GoFood/GrabFood/ShopeeFood), CCTV.
- **IT Office**: laptop/PC, email, akun dan password, jaringan, printer, software, akses baru. Admin mengatur cakupan kategori untuk office, outlet, atau keduanya. Kategori Transaksi POS khusus outlet.

Tiap subkategori punya: tim tujuan, prioritas default, SLA, field tambahan (form builder), wajib foto atau tidak, butuh approval atau tidak. Contoh field tambahan: kode aset (perangkat), nomor transaksi (POS).

## 7. Field tiket
Nomor otomatis (`INC-YYMM-00001`, `REQ-`, `PRB-`, `CHG-`, `PM-`), jenis, judul, deskripsi, pelapor, outlet/departemen (terisi otomatis), kontak, kategori, subkategori, aset terkait, dampak, urgensi, prioritas, status, tim, assignee, watcher, lampiran, waktu kejadian, waktu dibuat/direspons/selesai/ditutup, target SLA, sumber (web, QR, email, WhatsApp), solusi, akar masalah, biaya perbaikan, vendor, rating, komentar publik, catatan internal, log aktivitas.

## 7A. Form Void, Buka Menu, dan Tutup Menu

### Field umum
- Nama outlet (terisi otomatis)
- Nama PIC (wajib)
- Waktu kejadian (wajib): **date picker kalender dan time picker jam** sesuai Material 3. Default waktu sekarang, zona Asia/Jakarta, tidak boleh di masa depan.
- Jenis transaksi (wajib, daftar bisa diubah admin)
- Detail masalah (wajib)

### Void Transaksi
Crew memilih salah satu jenis void. Field dan bukti berubah sesuai pilihan.

| Jenis void | No transaksi | Bukti transaksi (wajib) |
|---|---|---|
| Pengganti transaksi | No transaksi salah (di-void) dan no transaksi benar (pengganti) | Bukti transaksi yang di-void dan bukti transaksi pengganti |
| Batal transaksi | No transaksi void | Bukti transaksi yang di-void |
| Hapus menu tersimpan | No transaksi void | Bukti transaksi/menu tersimpan |

Jenis transaksi Void: Takeaway dan Delivery (offline), GoFood, GrabFood, dan ShopeeFood. GoFood dan GrabFood sudah terintegrasi. Void untuk kedua kanal tersebut hanya tersedia untuk kondisi khusus: **Tidak dapat driver**, **Hujan**, atau **Lainnya** dengan keterangan wajib. Bukti transaksi tetap wajib sesuai jenis Void.

Validasi (klien dan server):
- Tidak bisa dikirim sebelum semua bukti wajib terunggah.
- Tiap bukti disimpan di slot terpisah (void / pengganti).
- No transaksi diawali `SM` diikuti angka. No salah dan no benar tidak boleh sama.
- Bandingkan nomor void/salah dan nomor benar dengan kedua kolom nomor di semua tiket Void lain yang belum Dibatalkan, termasuk Perlu Perbaikan. Kecualikan tiket yang sedang direvisi. Tampilkan peringatan tanpa membuka detail tiket di luar cakupan pengguna.

### Buka Menu dan Tutup Menu
Keduanya memakai field umum dan pilihan jenis transaksi yang sama: Semua penjualan (online dan offline), Online, Offline. Detail wajib menyebut menu yang diminta dibuka atau ditutup.

### Tampilan untuk agent
Detail tiket menampilkan bukti berdampingan dan ringkasan teks yang bisa disalin:

```
Format Void
Jenis void:
Nama Outlet:
Nama PIC:
Waktu Kejadian:
Jenis transaksi:
Kondisi khusus (GoFood/GrabFood, bila berlaku):
Detail masalah:
No transaksi void/salah:
No transaksi benar:
```

```
Format Menu
Jenis pengajuan (Buka Menu/Tutup Menu):
Nama Outlet:
Nama PIC:
Waktu Kejadian:
Jenis transaksi:
Detail masalah:
```

### Approval, penanganan IT, dan kirim ulang

| Pengajuan | Approval sebelum diproses IT |
|---|---|
| Void Takeaway dan Delivery | Wajib disetujui SA untuk area outlet |
| Void GoFood, GrabFood, dan ShopeeFood | Langsung ke IT |
| Buka Menu dan Tutup Menu | Wajib disetujui SA untuk area outlet |

- Jika pengaju adalah SA untuk outlet di areanya, teruskan langsung ke IT. Server memeriksa peran dan penugasan area.
- Saat **Menunggu Approval**, SA dapat menyetujui atau menolak dengan alasan wajib untuk penolakan. Status **Approval Ditolak** mengakhiri pengajuan tersebut.
- Mulai FASE 1, jadwalkan pengingat, eskalasi, dan pengalihan ke SA pengganti yang berwenang, termasuk eskalasi berulang ketika belum ada keputusan. Durasi, penerima, dan penugasan dapat dikonfigurasi. Waktu habis tidak menghasilkan approval otomatis. Eskalasi SLA IT masuk FASE 2.
- IT dapat memilih **Kembalikan** untuk memindahkan tiket ke **Perlu Perbaikan**, atau **Tolak** untuk memindahkannya ke **Ditolak IT** (final). Kedua tindakan membutuhkan alasan. Outlet melihat alasan dan hanya dapat mengirim ulang dari **Perlu Perbaikan**.
- Kirim ulang memakai nomor tiket yang sama dan menyimpan revisi. Outlet dapat memperbaiki bukti atau nomor pada Void, atau cakupan dan detail menu pada Buka/Tutup Menu. Validasi ulang dan terapkan aturan approval pada revisi baru. Simpan alasan, keputusan, aktor, dan waktu di audit.

## 8. Prioritas dan SLA (nilai CONTOH, semua bisa dikonfigurasi)
Prioritas dihitung dari Dampak x Urgensi.

| Prioritas | Contoh | Respons | Selesai |
|---|---|---|---|
| P1 Kritis | Outlet tidak bisa jualan, internet/server kantor mati, insiden keamanan data | 15 menit | 4 jam |
| P2 Tinggi | QRIS mati, printer kasir mati, void, buka menu, tutup menu | 30 menit | 8 jam |
| P3 Sedang | Printer struk bermasalah tapi ada cadangan | 2 jam | 2 hari kerja |
| P4 Rendah | Permintaan ATK, perbaikan kosmetik | 1 hari kerja | 5 hari kerja |

- Kalender kerja per tim: jam operasional outlet (CONTOH 10.00-22.00, 7 hari), jam office (CONTOH Senin-Jumat 08.00-17.00), hari libur nasional.
- P1 memakai notifikasi beruntun sampai ada yang mengakui.
- Eskalasi 4 level: 50% waktu ke assignee, 75% ke supervisor, 100% ke kepala IT, 150% ke manajemen.
- SLA pause pada status Menunggu Pelapor, Menunggu Sparepart, Menunggu Approval, dan Perlu Perbaikan yang menunggu outlet. Status Menunggu Vendor dapat diatur pause atau tidak.

## 9. Workflow
Baru > Ditugaskan > Diproses > (Menunggu ...) > Selesai > Ditutup. Tambahan: Dibatalkan, Dibuka Lagi. Transaksi POS memakai Menunggu Approval, Approval Ditolak, Perlu Perbaikan, dan Ditolak IT sesuai bagian 7A.
- Transisi yang tidak valid ditolak server.
- Selesai wajib mengisi solusi. Pelapor konfirmasi; jika diam 3 hari, tutup otomatis.
- Ikuti tabel transisi di `docs/DISCOVERY.md` untuk izin dan pembatalan. Sebelum tiket ditutup, SO terverifikasi atau pelapor office dapat melaporkan masalah belum beres dengan alasan wajib sehingga Selesai kembali ke Diproses, jadwal tutup otomatis dibatalkan, dan siklus penyelesaian yang sama dilanjutkan.
- Buka lagi maksimal 7 hari setelah ditutup.
- Deteksi duplikat umum di FASE 2 memperingatkan tiket terbuka dengan outlet dan subkategori yang sama. Peringatan nomor Void di FASE 1 mengikuti bagian 7A.
- Gangguan massal (misal QRIS down di banyak outlet): satu tiket induk, tiket anak ikut ter-update.
- Aturan otomatis: routing per kategori + area, pembagian round-robin atau beban paling ringan, reassign jika assignee tidak aktif.
- Approval berjenjang untuk permintaan dan biaya, berdasarkan batas nominal yang dikonfigurasi.

## 10. Modul
1. Portal pelapor (self-service)
2. Workspace agent (antrean, filter tersimpan, bulk action, balasan template)
3. Katalog layanan
4. SLA, eskalasi, automation rules
5. Aset IT per outlet (riwayat tiket, garansi, biaya, QR code)
6. Preventive maintenance
7. Vendor dan kontrak
8. Knowledge base (saran artikel saat mengetik judul tiket)
9. Problem dan Change management
10. Dashboard dan laporan
11. Admin: master data, user, role, kategori, form, SLA, kalender, template notifikasi, import CSV

## 11. Notifikasi
In-app, web push, dan email (SMTP dapat dikonfigurasi). WhatsApp lewat adapter ke WhatsApp Business API resmi, bisa dinyalakan belakangan. Antrekan pengiriman dengan retry dan log. Jangan kirim isi sensitif di notifikasi.

Buka notifikasi in-app melalui ikon lonceng di bilah aplikasi. Tampilkan titik pada lonceng selama masih ada notifikasi yang belum dibaca. Sertakan jumlah notifikasi belum dibaca pada label aksesibel tombol.

## 12. Dashboard dan KPI
Tiket terbuka per prioritas, kepatuhan SLA respons dan selesai, rata-rata waktu respons dan penyelesaian, umur backlog, reopen rate, rating kepuasan, 10 outlet dan 10 aset paling bermasalah, biaya perbaikan per outlet, jumlah void per outlet dan per jenis void, hasil akhir transaksi POS, serta jumlah pengembalian oleh IT. Ukur umur Menunggu Approval dan waktu keputusan approval terpisah dari SLA IT. Filter tanggal, area, outlet, tim, kategori. Export CSV/XLSX dan PDF. Definisikan rumus tiap KPI di `docs/METRICS.md`.

## 13. UI/UX: Material Design 3 (https://m3.material.io)
**Catatan teknis penting:** `@material/web` berstatus maintenance mode dan Material 3 Expressive belum diimplementasikan resmi untuk web. Jadi jangan bergantung pada library itu. Ikuti spesifikasi M3, terapkan sebagai design token (CSS custom properties) pada komponen sendiri di atas primitive yang aksesibel. Jika repo sudah punya library UI, pakai itu dan pasang token M3.

- Gunakan satu skema warna terang pada semua perangkat dengan `@material/material-color-utilities`. Warna primary berasal dari ungu `#5B338A`, tertiary dari pink `#FF009C`, serta secondary dan aksen dari kuning `#FFCE00`.
- Kontras: teks putih di atas `#FF009C` hanya sekitar 3,7:1 dan di atas `#FFCE00` sekitar 1,5:1. Jangan pakai untuk teks kecil; gunakan pasangan role `on-*` dari skema M3.
- Pakai color role, type scale, shape, elevation, state layer, dan motion token M3. Dilarang hex atau ukuran hardcode di komponen.
- Window size class: compact <600 (navigation bar bawah, FAB "Buat Tiket"), medium 600-839 dan expanded 840-1199 (navigation rail), large >=1200 (rail diperluas, layout list-detail).
- Gunakan lebar halaman yang tersedia dengan margin responsif yang rapat. Susun bidang formulir berdampingan jika ruang mencukupi dan bertumpuk pada layar sempit.
- Tampilkan logo Orins pada halaman masuk dan bilah aplikasi. Letakkan lonceng notifikasi dan tombol profil berbingkai di kanan atas. Gunakan foto profil jika tersedia dan ikon orang jika belum tersedia. Kedua tombol memiliki label aksesibel tanpa teks yang terlihat di bilah aplikasi.
- Komponen: top app bar, FAB, chips untuk status/filter, cards, list, data table, dialog, bottom sheet, snackbar, stepper untuk form, date picker, time picker.
- Prioritas dan status tidak boleh dibedakan dengan warna saja; sertakan ikon dan teks.
- Aksesibilitas WCAG 2.1 AA, target sentuh minimal 48x48, navigasi keyboard, label screen reader.
- Setiap layar punya state loading (skeleton), kosong, error, offline, dan tanpa izin.

**Alur outlet (paling penting):** scan QR outlet/perangkat atau tekan FAB > pilih kategori dengan ikon besar > foto > satu kalimat keluhan > kirim. Outlet dan pelapor terisi otomatis. Bahasa sederhana, tanpa istilah ITIL. Void, Buka Menu, dan Tutup Menu memakai form khusus di bagian 7A.

**Layar wajib:** Login, Beranda pelapor, Buat tiket, Detail tiket (timeline), Antrean agent (table dan kanban), Detail aset, Approval, Dashboard, Knowledge base, Admin.

## 14. Non-fungsional
- Submit tiket dan kirim ulang wajib idempotent sejak FASE 1. FASE 2 menambahkan PWA untuk HP Android kelas bawah dan koneksi lambat dengan draft dan foto offline yang disinkronkan memakai key yang sama.
- Gunakan antarmuka penyimpanan bukti yang bisa diganti. Disk lokal tersedia untuk development dan adapter kompatibel S3 dapat digunakan ketika penyedia telah dipilih.
- Kompres foto di perangkat (maks. sisi panjang 1600 px). Nomor transaksi pada bukti harus tetap terbaca.
- Daftar tiket tampil < 2 detik (p95) pada data 100.000 tiket; pagination dan index di server.
- PostgreSQL: migration berversi, foreign key dan constraint, waktu disimpan sebagai `timestamptz`, file disimpan di luar database (database hanya metadata).
- Pakai `id bigint GENERATED ALWAYS AS IDENTITY` sebagai primary key untuk entitas. Tabel relasi dapat memakai key komposit. Nomor tiket UNIQUE. Gunakan FK yang diindeks dan ON DELETE RESTRICT pada master dan transaksi, serta FK komposit yang mencegah lampiran dirujuk oleh revisi tiket lain. CHECK mewajibkan tepat satu lokasi tiket, outlet atau departemen. Audit append-only. Inisialisasi baseline ini pada database kosong yang dipilih. Database versi lama memerlukan persetujuan terpisah sebelum diinisialisasi ulang.
- Keamanan: validasi input server, proteksi XSS/CSRF/SQL injection, rate limit, validasi tipe dan ukuran file, lampiran tidak bisa diakses publik, hash password/PIN, lockout, session timeout, audit log append-only.
- Data pribadi mengikuti UU PDP (UU 27/2022): minimalkan data dan atur retensi.
- Secrets hanya di environment variable; sediakan `.env.example`.
- Backup harian PostgreSQL dan bukti ke penyimpanan di luar server, dengan prosedur restore yang diuji. Ukur pertumbuhan disk dan terapkan retensi bukti yang disetujui, termasuk masa simpan salinan backup. Lihat estimasi di `docs/DISCOVERY.md`.
- API terdokumentasi (OpenAPI) dan webhook, supaya nanti bisa menerima alert dari MikroTik/Omada untuk membuat tiket otomatis.

## 15. Fase
1. **MVP**: auth dan verifikasi SO, akun individual office yang dibuat admin, master outlet/departemen, kategori IT Office dan departemen otomatis, tiket pribadi office, form Void, Buka Menu, dan Tutup Menu, approval SA dengan pengingat, eskalasi dan pengganti, routing IT yang dapat diatur admin, idempotency submit/kirim ulang dan penolakan final, lampiran privat, komentar, assignment, notifikasi in-app dan email.
2. **SLA**: kalender, eskalasi, automation, duplikat, tiket induk-anak, dashboard dasar, PWA offline.
3. **Operasional**: katalog, approval, aset, QR, preventive maintenance, vendor.
4. **Insight**: knowledge base, laporan lengkap, export, rating.
5. **ITSM lanjut**: problem, change, WhatsApp, integrasi monitoring.

## 16. Definition of Done (tiap fase)
- Migration dan seed data contoh bisa dijalankan dari nol, dan aman pada database yang sudah berisi data.
- Lint, type check, unit test, integration test, dan build lulus.
- Test wajib FASE 1: hak akses lintas outlet/area, PIN SO, transisi dan alasan wajib, penugasan approval tertunda tanpa auto-approve, validasi bukti, kondisi khusus dan cakupan duplikat Void, serta retry dan konkurensi submit/kirim ulang. Test jam SLA dan submit ganda saat offline masuk FASE 2.
- E2E: crew membuat tiket > agent mengerjakan > supervisor outlet mengonfirmasi.
- E2E office: pelapor membuat tiket > IT mengerjakan > Selesai > pelapor mengonfirmasi. Uji juga Masalah belum beres sebelum penutupan dan percobaan akses tiket/lampiran oleh karyawan lain.
- Ambil tangkapan layar utama dalam tema terang pada lebar 360, 768, dan 1440 px.
- README, panduan deploy, rollback, dan panduan singkat untuk crew outlet.
- Laporan akhir: yang selesai, yang belum, asumsi, dan risiko.

FASE 0 telah disetujui. Kerjakan FASE 1 saja, laporkan hasilnya, dan tunggu persetujuan sebelum fase berikutnya.
