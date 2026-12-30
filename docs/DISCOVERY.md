# FASE 0 · Discovery Orins Helpdesk

## Temuan repository dan cakupan

Folder proyek memiliki Git tanpa commit lokal saat diperiksa. Branch GitHub `main` saat itu hanya berisi file prompt yang identik dengan salinan di Desktop. Tidak ditemukan kode Intranet OrinsCorp, login, master outlet, atau inventaris aset di repo ini. Rancangan berikut mengasumsikan aplikasi baru. Jika Intranet terpisah dikonfirmasi, periksa stack dan kontraknya sebelum FASE 1 agar login dan master resmi dapat dipakai ulang. Jika stack Intranet berbeda dari TypeScript/PostgreSQL, ajukan opsi integrasi atau migrasi untuk diputuskan sebelum implementasi.

Helpdesk menangani laporan dan permintaan IT untuk office serta outlet. SA berarti Supervisor Area dan SO berarti Supervisor Outlet. Void Transaksi, Buka Menu, dan Tutup Menu diproses oleh tim IT yang ditentukan admin per subkategori. Cakupan desain minimal 200 outlet, 1.000 pengguna, dan 100.000 tiket per tahun. Target pengalaman utama adalah crew bisa mengirim insiden sederhana dari HP dalam kurang dari 60 detik.

| Keputusan | Status |
|---|---|
| Server target | 2 vCPU, RAM 8 GB, disk NVMe 100 GB, bandwidth 8 TB. Hosting dan OS belum dikonfirmasi. |
| Login supervisor | SO memakai email outlet dan SA memakai email pribadi. Belum dikonfirmasi apakah email outlet SO menunjuk ke akun bersama crew atau akun terpisah. Kedua skenario mewajibkan verifikasi identitas dan PIN SO untuk tindakan SO. |
| Sumber data outlet | Sumber master outlet dan pemetaan outlet ke area belum dikonfirmasi. |

Lihat [keputusan terbuka](OPEN_QUESTIONS.md) untuk informasi yang diperlukan sebelum menetapkan integrasi dan deploy.

## Arsitektur usulan

- **Web** · React dengan TypeScript `strict`, responsif dan siap PWA. Bahasa Indonesia dengan string i18n, waktu Asia/Jakarta. Gunakan primitive aksesibel dan token CSS M3. Turunkan satu skema terang memakai Material Color Utilities dengan sumber ungu `#5B338A`, pink `#FF009C`, dan kuning `#FFCE00`. Pakai pasangan role `on-*` dan verifikasi kontras WCAG 2.1 AA. Status dan prioritas memakai label dan ikon. Siapkan uji keyboard, screen reader, target sentuh 48 px, dan kontras.
- **API** · Node.js dengan TypeScript `strict` sebagai aplikasi modular. Modul identitas, organisasi, tiket, dan notifikasi membentuk MVP. Kontrak REST/OpenAPI dan validasi server menyertai tiap fase. Tetapkan hak akses saat membentuk query dan saat mengubah data. Terapkan validasi input, proteksi XSS/CSRF, kueri berparameter, rate limit, hash untuk kredensial lokal, lockout, dan kedaluwarsa sesi. Lihat [pilihan framework API, ORM, dan library UI](../PLANS.md#pilihan-teknologi).
- **Identitas** · Usulkan sesi cookie aman dengan akun individual office/IT. SA login dengan email pribadi dan hanya dapat mengakses area tugasnya. Untuk rancangan sementara, email outlet membentuk sesi outlet saja, baik jika akun SO dan crew sama maupun terpisah. Crew memilih profil dan PIN crew untuk bertindak. Untuk konfirmasi penyelesaian, rating, atau keputusan approval SO sesuai fase dan cakupan, pilih identitas SO yang ditugaskan ke outlet itu dan verifikasi PIN pribadi SO untuk tindakan yang diminta. Server mengikat hasil verifikasi sekali pakai ke sesi, aktor, outlet, tindakan, dan tiket atau approval sasaran. Periksa ulang penugasan serta versi saat mutasi. Ganti profil atau logout mencabut verifikasi yang belum dipakai. Catat akun sesi dan pelaku aktual dalam audit. Status login melalui email outlet, PIN crew, atau pilihan profil SO saja tidak memberikan hak SO.
- **Data** · PostgreSQL, migrasi berversi dan seed CONTOH, foreign key dan constraint. Simpan waktu sebagai `timestamptz`. Alokasikan nomor per jenis dan bulan Jakarta secara atomik dengan constraint unik. Gunakan pagination cursor dan indeks sesuai filter, antara lain outlet/status/waktu, tim/status/waktu, dan nomor transaksi Void. Uji target p95 daftar tiket <2 detik pada 100.000 tiket dengan cakupan role yang berbeda.
- **Bukti** · Simpan file di penyimpanan privat dan metadata di PostgreSQL. Proses unggah melalui draft atau tiket dengan kuota, validasi ukuran dan tipe berdasarkan isi, dan otorisasi saat dibuka. Thumbnail mewarisi izin file. Kompres foto di perangkat dengan sisi panjang maksimal 1600 px dan tinjau keterbacaan nomor transaksi. Catat akses dan kebijakan retensi sesuai kebutuhan bisnis.
- **Pekerjaan latar** · Gunakan worker dengan outbox transaksional PostgreSQL, retry, deduplikasi, dan log. MVP mencakup in-app dan SMTP. Web push dapat ditambahkan bersama PWA, WhatsApp melalui adapter Business API resmi di FASE 5. Notifikasi menampilkan ringkasan minimal dan tautan terautentikasi. Gunakan antrean yang sama untuk penutupan otomatis, SLA, PM, dan ekspor saat modul tersedia.
- **Idempotency** · Di FASE 1, submit dan kirim ulang mewajibkan `Idempotency-Key` yang dibuat klien dan dipakai ulang untuk retry permintaan yang sama. Server membatasi key pada aktor terverifikasi, outlet atau cakupan, dan operasi beserta targetnya. Simpan hasil dan sidik payload (termasuk referensi bukti dan versi yang diajukan) dalam transaksi yang sama dengan tiket/revisi, audit, dan outbox. Setelah otorisasi, replay key dan payload identik mengembalikan hasil yang tercatat sebelum mengevaluasi ulang transisi terhadap status yang mungkin sudah berubah. Key yang sama dengan payload lain ditolak sebagai konflik. Request serentak dengan key sama hanya boleh menghasilkan satu mutasi.
- **Offline** · FASE 2 menambahkan penyimpanan draft dan bukti di perangkat, terikat pada identitas crew dan outlet. Setelah koneksi dan identitas aktif pulih, klien mengunggah bukti lalu menyinkronkan permintaan dengan idempotency key yang sama. Tampilkan status antrean dan retry saat aplikasi dibuka kembali. Draft unggahan di server untuk FASE 1 merupakan alur online.
- **Deploy** · Usulan topologi adalah HTTPS, web/API, worker, PostgreSQL, dan penyimpanan privat. Gunakan target 2 vCPU dan RAM 8 GB untuk pengujian beban, serta ukur pemakaian disk NVMe 100 GB dan bandwidth 8 TB. Gunakan konfigurasi dari environment dan dokumentasikan `.env.example` saat implementasi.

### Estimasi disk, retensi bukti, dan backup

| Komponen | Estimasi awal · CONTOH |
|---|---|
| Pertumbuhan bukti | Jika 100.000 tiket/tahun rata-rata menyimpan 2 foto × 0,4 MB setelah kompresi, hasilnya 80 GB/tahun. Dengan tambahan 20% untuk revisi dan thumbnail, perkirakan 96 GB/tahun atau 8 GB/bulan. Asumsi rata-rata berlaku untuk seluruh tiket, termasuk tiket tanpa foto. |
| Retensi bukti aktif | Usulan awal 180 hari sejak tiket mencapai status terminal, dengan pengecualian untuk kasus yang perlu dipertahankan. Jika rata-rata tiket aktif 30 hari, jendela penyimpanan sekitar 210 hari atau 55 GB bukti pada laju di atas. Retensi 365 hari setelah status terminal akan memerlukan sekitar 104 GB bukti saja. |
| Kapasitas server | Jika bukti aktif ditempatkan pada NVMe server, anggarkan tambahan 30 GB sebagai CONTOH untuk OS, aplikasi, PostgreSQL, log, dan ruang sementara. Pada skenario 180 hari, total indikatif sekitar 85 GB dari 100 GB, sebelum variasi volume. Ukur ukuran bukti aktual, masa aktif tiket, pertumbuhan database, dan ruang kosong dalam pengujian. |
| Backup di luar server | Backup PostgreSQL dan bukti setiap hari ke penyimpanan privat yang terpisah dari server aplikasi. Usulan retensi backup 30 hari, terpisah dari retensi bukti aktif. Uji restore database beserta bukti serta kecocokan metadata dan file. Hitung kebutuhan kapasitas backup berdasarkan snapshot, perubahan harian, dan overhead penyedia setelah pilihan penyimpanan ditetapkan. |

Retensi mulai dihitung sejak status terminal terakhir. Pengecualian retensi, jadwal penghapusan, tujuan backup, dan RPO/RTO perlu dikonfirmasi. Saat restore, terapkan kembali aturan kedaluwarsa bukti. Riwayat tiket tetap menandai bukti yang telah dihapus sesuai retensi.

### Pilihan penyimpanan bukti aktif

| Aspek | NVMe di server aplikasi | Object storage privat |
|---|---|---|
| Biaya | Pakai kapasitas 100 GB yang sudah direncanakan. Pertumbuhan dapat memerlukan upgrade disk/server. Backup luar server tetap menambah biaya. | Biaya kapasitas per GB-bulan, request, dan transfer bergantung penyedia serta volume. Backup independen tetap perlu dianggarkan pada kedua pilihan. |
| Backup | Salin file yang cocok dengan snapshot metadata PostgreSQL ke luar server. Perlu ruang sementara, pemantauan keberhasilan, dan pengaturan retensi. | Versi objek atau aturan umur dapat membantu operasional. Rencanakan salinan backup terpisah dan katalog versi objek yang cocok dengan metadata PostgreSQL. |
| Restore | Pulihkan database, file, dan izin ke server pengganti. Waktu pemulihan dipengaruhi volume file yang harus disalin kembali. | Pulihkan database dan cocokkan objek/versinya. Jika sumber aktif hilang, salin dari backup ke tempat pengganti. Uji akses privat dan kecocokan metadata pada kedua skenario. |
| Kompleksitas | Akses sistem file lebih sederhana untuk satu server. Aplikasi mengelola kuota, penghapusan, dan jalur dari satu host. | Memerlukan konfigurasi kredensial, izin objek, lifecycle, dan retry jaringan. Kapasitas akun penyimpanan bisa bertambah tanpa upgrade disk aplikasi. |

**Rekomendasi untuk ditinjau** · Pilih object storage privat untuk bukti aktif bila biaya penyedia, koneksi, dan target restore dapat diterima. Skenario NVMe yang ada memperkirakan 85 GB dari 100 GB pada retensi contoh 180 hari, sehingga kapasitas tersisa sensitif terhadap lonjakan unggahan. Jika NVMe dipilih, ukur volume dan sisakan ruang untuk database, log, dan proses restore. Pilihan, anggaran, dan penyedia menunggu keputusan. Backup harian tetap di luar server pada kedua opsi.

## ERD konseptual

```mermaid
erDiagram
    COMPANY ||--o{ BRAND : memiliki
    BRAND ||--o{ AREA : memiliki
    AREA ||--o{ OUTLET : membawahi
    COMPANY ||--o{ DEPARTMENT : memiliki
    ACCOUNT ||--o{ ROLE_ASSIGNMENT : menerima
    ACCOUNT ||--o{ SESSION : membuka
    OUTLET_IDENTITY ||--o{ OUTLET_ROLE_ASSIGNMENT : menerima
    OUTLET ||--o{ OUTLET_ROLE_ASSIGNMENT : mencakup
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
    OUTLET_IDENTITY o|--o{ TICKET : melaporkan
    ASSET ||--o{ TICKET : terkait
    TEAM ||--o{ TICKET : menangani
    TEAM ||--o{ TEAM_MEMBERSHIP : berisi
    ACCOUNT ||--o{ TEAM_MEMBERSHIP : bergabung
    TEAM ||--o{ BUSINESS_CALENDAR : memakai
    BUSINESS_CALENDAR ||--o{ CALENDAR_HOLIDAY : mengecualikan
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
    TICKET o|--o{ ATTACHMENT : memiliki
    ACCOUNT ||--o{ TICKET_DRAFT : membuat
    OUTLET_IDENTITY o|--o{ TICKET_DRAFT : bertindak
    TICKET o|--o{ TICKET_DRAFT : direvisi
    TICKET_DRAFT o|--o{ ATTACHMENT : menampung
    TICKET ||--o{ APPROVAL_STEP : memerlukan
    POS_REVISION o|--o{ APPROVAL_STEP : dirujuk
    APPROVAL_STEP ||--o{ APPROVAL_ASSIGNMENT : menugaskan
    ACCOUNT o|--o{ APPROVAL_ASSIGNMENT : approver_akun
    OUTLET_ROLE_ASSIGNMENT o|--o{ APPROVAL_ASSIGNMENT : approver_outlet
    TICKET ||--o{ ACTIVITY_EVENT : merekam
    ACTIVITY_EVENT ||--o{ NOTIFICATION_OUTBOX : menjadwalkan
    NOTIFICATION_OUTBOX ||--o{ NOTIFICATION : menerbitkan
    TICKET ||--o| RATING : menerima
    ACCOUNT ||--o{ NOTIFICATION : menerima
    ACCOUNT ||--o{ IDEMPOTENCY_RECORD : mengirim
    KNOWLEDGE_ARTICLE }o--o{ SUBCATEGORY : membantu
```

Diagram menunjukkan relasi konseptual. Aset dan tiket memakai outlet atau departemen yang sesuai. Tiket outlet yang diajukan melalui sesi email outlet mencatat akun sesi dan identitas personal yang terverifikasi. Penugasan merekam tim dan assignee. Assignment role menyimpan cakupan organisasi atau tim. Watcher tetap harus memiliki hak baca tiket. Approval merekam aturan dan urutan yang berlaku saat tiket diajukan.

`OUTLET_IDENTITY` menyimpan satu identitas personal dan kredensial PIN yang terpisah dari akun login outlet. `OUTLET_ROLE_ASSIGNMENT` menyimpan penugasan aktif dengan `outlet_identity_id`, `outlet_id`, kode role (Crew atau SO), dan masa berlaku. Satu SO dapat memiliki beberapa outlet melalui satu penugasan per outlet, tanpa menggandakan identitas atau PIN. Server mencocokkan penugasan aktif dengan outlet sesi dan outlet tiket.

`APPROVAL_ASSIGNMENT` menyimpan approver utama, pengganti, dan riwayat perpindahan. Setiap penugasan menunjuk tepat satu dari `account_id` untuk approver berbasis akun seperti SA, atau `outlet_role_assignment_id` untuk approver SO di FASE 3. Untuk keputusan SO, server memeriksa bahwa referensi itu masih aktif, ber-role SO, dan cocok dengan outlet tiket. Verifikasi identitas dan PIN SO tetap wajib untuk keputusan tersebut.

`TEAM_MEMBERSHIP` menyimpan keanggotaan aktif yang dipakai saat assignment. `CALENDAR_HOLIDAY` menyimpan pengecualian tanggal pada kalender tim. `TICKET_DRAFT` menyimpan draft online, pemilik, cakupan, kedaluwarsa, serta target dan versi untuk revisi. Lampiran draft belum terikat tiket sampai submit berhasil. `NOTIFICATION_OUTBOX` menyimpan jadwal, penerima, kanal, dan hasil percobaan kerja. `IDEMPOTENCY_RECORD` menyimpan cakupan aktor, key, sidik payload, dan hasil mutasi.

Entitas tiket menyimpan jenis, nomor, pelapor dan kontak, sumber, judul/deskripsi, subkategori, lokasi, aset opsional, dampak, urgensi, prioritas, tim, penanggung jawab, status, waktu kejadian serta siklus hidup. Solusi, akar masalah, biaya, dan vendor tersedia sesuai tahap. Event merekam perubahan status, pelaku, dan waktu. `TICKET_LINK` membedakan induk-anak, Problem–Inciden, dan relasi lain. `SLA_CLOCK` menyimpan target respons dan selesai, versi kebijakan, kalender, rentang pause, serta hasil. Pada tiket POS, versi pengajuan menyimpan field yang dikirim dan referensi ke lampiran per slot. Lampiran menyimpan identitas pengunggah, metadata file, dan referensi penyimpanan.

## Workflow dan formulir POS

- **Tiket** · Baru → Ditugaskan → Diproses → Selesai → Ditutup. Status menunggu, Dibatalkan, dan Dibuka Lagi mengikuti transisi dan hak yang eksplisit. Selesai memerlukan solusi. Penutupan otomatis setelah 3 hari tanpa konfirmasi dan reopen maksimal 7 hari setelah penutupan mengikuti keputusan kalender yang dicatat. Simpan peristiwa status dan assignment dalam transaksi yang sama dengan perubahan tiket.
- **Routing dan SLA** · Route kategori + area. Admin menetapkan tim IT tujuan untuk Void, Buka Menu, dan Tutup Menu. FASE 2 menambahkan round-robin atau beban terendah, reassign agent tidak aktif, indikator duplikat outlet/subkategori untuk tiket terbuka, dan propagasi perubahan induk ke anak dengan audit. Atur jam kerja/libur per tim, prioritas dampak × urgensi, pengingat P1 sampai diakui, eskalasi 50/75/100/150%, serta pause pada Menunggu Approval dan Perlu Perbaikan saat menunggu outlet. Override prioritas oleh supervisor IT memerlukan alasan.
- **Void Transaksi** · Isi outlet otomatis, wajibkan PIC, jenis transaksi, detail, serta tanggal dan jam kejadian. Picker memakai waktu Jakarta dengan default sekarang dan menolak masa depan. Pengganti transaksi mewajibkan nomor salah dan pengganti yang berbeda serta dua slot bukti. Batal transaksi dan Hapus menu tersimpan mewajibkan nomor void dan bukti pada slot void. Nomor harus berupa `SM` diikuti angka. Validasi tipe, kepemilikan, dan kelengkapan slot di server serta validasi form di klien.
- **Buka Menu dan Tutup Menu** · Keduanya memakai field yang sama, dengan pilihan Semua penjualan, Online, atau Offline dan detail menu yang akan dibuka atau ditutup. Tampilkan jenis pengajuan pada ringkasan yang bisa disalin. Untuk Void transaksi pengganti, tampilkan dua bukti berdampingan pada layar lebar dan bertumpuk berlabel pada layar sempit.

### Peringatan duplikat Void

Saat cek awal, submit, dan kirim ulang, bandingkan nomor void/salah dan nomor benar (jika ada) dengan kedua kolom nomor pada semua tiket Void **lain** yang belum berstatus **Dibatalkan**. Tiket lain yang berstatus **Perlu Perbaikan**, menunggu approval, selesai, atau ditolak juga ikut diperiksa. Saat revisi, kecualikan hanya tiket yang sedang direvisi dari himpunan tiket yang belum Dibatalkan. Rancangan sementara memakai revisi terakhir yang diajukan pada tiket pembanding dan memperlakukan keempat kombinasi kolom sebagai peringatan. Hasil yang ada di luar cakupan baca pengguna disajikan sebagai peringatan umum tanpa nomor tiket, outlet, atau bukti. Aturan untuk nomor pengganti, cakupan bisnis nomor, dan penggunaan riwayat revisi dicatat di [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

### Approval dan pemrosesan transaksi POS di FASE 1

| Pengajuan | Jalur sebelum IT | Validasi khusus |
|---|---|---|
| Void Takeaway dan Delivery (offline) | Menunggu approval SA untuk area outlet | Bukti sesuai jenis Void |
| Void GoFood dan GrabFood | Langsung ke IT | Kanal sudah terintegrasi. Hanya untuk kondisi khusus **Tidak dapat driver**, **Hujan**, atau **Lainnya** dengan keterangan wajib. Bukti sesuai jenis Void tetap wajib. |
| Void ShopeeFood | Langsung ke IT | Bukti sesuai jenis Void |
| Buka Menu dan Tutup Menu | Menunggu approval SA untuk area outlet | Kedua pengajuan memakai field yang sama. Detail wajib menyebut menu yang diminta dibuka atau ditutup. |

Pengajuan oleh SA untuk outlet di area tugasnya langsung ke tim IT yang ditetapkan admin. Server mengambil peran dan cakupan area dari penugasan akun serta mencatat pengecualian pada audit. IT baru dapat memproses revisi yang telah memenuhi aturan approval. Pengajuan yang membutuhkan approval terlihat oleh SA dalam areanya dan pelapor yang berhak.

### Pengingat dan eskalasi approval SA

Mulai FASE 1, worker menjadwalkan pengingat untuk setiap revisi aktif di **Menunggu Approval**. Admin mengonfigurasi jeda, penerima, kanal in-app/email, dan penugasan SA pengganti yang berwenang untuk area outlet. Pengganti ditetapkan per area dengan masa berlaku dan audit. Jika SA utama sedang tidak tersedia dan pengganti aktif sudah ditetapkan, tugas dapat langsung diarahkan ke pengganti. Jika tugas sudah berjalan, aturan eskalasi dapat mengalihkan tugas ke pengganti yang valid. Hanya approver yang sedang ditugaskan yang dapat memutuskan revisi tersebut. Penerima eskalasi yang tidak punya penugasan hanya menerima pemberitahuan.

| Tahap | Waktu dan penerima · CONTOH yang dapat dikonfigurasi |
|---|---|
| Pengingat | 30 menit sejak masuk Menunggu Approval. Beri tahu SA yang ditugaskan. |
| Eskalasi | 60 menit. Beri tahu SA yang ditugaskan dan penerima eskalasi area, misalnya koordinator operasional yang ditetapkan admin. |
| Pengalihan | 120 menit. Alihkan tugas ke SA pengganti aktif jika dinyatakan memenuhi syarat untuk area tersebut. Jika tidak ada, beri tahu penerima eskalasi dan pertahankan status Menunggu Approval. |
| Eskalasi lanjutan | Jika SA pengganti belum memutuskan 120 menit sejak menerima penugasan, ingatkan pengganti dan beri tahu penerima eskalasi area setiap 120 menit selagi status Menunggu Approval. Jika pada pengalihan belum ada pengganti, ulangi pemberitahuan ke penerima eskalasi area setiap 120 menit sejak percobaan pengalihan. Interval dan penerima dapat dikonfigurasi. |

Durasi contoh memakai waktu berlalu. Kalender dan ambang final menunggu persetujuan. Pengingat, eskalasi, dan pengalihan tidak menyetujui tiket secara otomatis. Worker mengecek status, versi, dan penugasan sebelum mengirim atau mengalihkan. Gunakan kunci deduplikasi per revisi, tahap, periode pengingat, penerima, dan kanal untuk retry. Hentikan pekerjaan tertunda setelah keputusan, pembatalan, atau pergantian revisi. Ukur waktu tunggu approval secara terpisah dari SLA IT.

### Tabel transisi status

Tabel berikut menjadi acuan workflow usulan. **Status penanganan aktif** untuk tindakan POS **Kembalikan** dan **Tolak** mencakup **Ditugaskan**, **Diproses**, **Menunggu Pelapor**, **Menunggu Sparepart**, dan **Menunggu Vendor**. Sebagai rancangan sementara, tiket Baru harus ditugaskan dahulu. Pembatalan di **Menunggu Approval** dan **Perlu Perbaikan** diizinkan sesuai baris pembatalan. Batas pembatalan setelah penugasan, daftar status penanganan aktif, dan pelaku penutupan/reopen dicatat untuk persetujuan.

| Status asal | Aksi | Status tujuan | Pelaku | Syarat | Alasan wajib? |
|---|---|---|---|---|---|
| Draf online (belum menjadi tiket) | Kirim | Menunggu Approval | Pengaju berwenang | Form dan bukti sah, idempotency key, aturan mewajibkan approval | Tidak |
| Draf online (belum menjadi tiket) | Kirim | Baru | Pengaju berwenang | Form dan bukti sah, idempotency key, langsung ke tim IT menurut aturan | Tidak |
| Menunggu Approval | Setujui | Baru | SA yang sedang ditugaskan untuk approval POS, atau approver sah untuk alur katalog/biaya di FASE 3 | Revisi aktif. Jika approval berjenjang, keputusan ini menyelesaikan tingkat terakhir. | Tidak |
| Menunggu Approval | Setujui tingkat berjalan | Menunggu Approval | Approver yang ditugaskan · FASE 3 | Masih ada tahap approval berikutnya untuk alur berjenjang. | Tidak |
| Menunggu Approval | Tolak approval | Approval Ditolak | SA yang sedang ditugaskan untuk area outlet, atau approver sah untuk alur katalog/biaya di FASE 3 | Revisi aktif. Alasan tampil kepada pelapor. | Ya |
| Menunggu Approval | Ingatkan, eskalasi, atau alihkan approval | Menunggu Approval | Worker berdasarkan konfigurasi, atau admin penugasan untuk pengalihan sah | Status dan revisi aktif. Pengganti memenuhi cakupan dan masa penugasan. | Ya untuk pengalihan manual. Otomatis mencatat aturan pemicu. |
| Baru, Menunggu Approval, Perlu Perbaikan | Batalkan | Dibatalkan | Pengaju asli yang masih berwenang, atau SO terverifikasi untuk outletnya | Rancangan sementara. Kenali pengaju berdasarkan identitas personal. Hentikan approval, penjadwalan pengingat, dan kirim ulang terkait. | Ya |
| Baru, Dibuka Lagi | Tugaskan | Ditugaskan | Supervisor IT dalam cakupan atau aturan assignment yang berlaku | Tim dan agent aktif serta berwenang. | Tidak |
| Ditugaskan, Diproses, Menunggu Pelapor, Menunggu Sparepart, Menunggu Vendor | Alihkan penugasan | Status asal | Supervisor IT dalam cakupan atau aturan assignment yang berlaku | Agent baru berwenang, perubahan tercatat. | Tidak |
| Ditugaskan | Mulai proses | Diproses | Agent IT yang berwenang pada tiket | Memiliki atau menerima penugasan aktif. | Tidak |
| Diproses | Tandai menunggu pelapor | Menunggu Pelapor | Agent IT yang berwenang pada tiket | Catat kebutuhan dari pelapor. | Ya |
| Diproses | Tandai menunggu sparepart | Menunggu Sparepart | Agent IT yang berwenang pada tiket | Catat kebutuhan sparepart. | Ya |
| Diproses | Tandai menunggu vendor | Menunggu Vendor | Agent IT yang berwenang pada tiket | Catat ketergantungan vendor. | Ya |
| Menunggu Pelapor, Menunggu Sparepart, Menunggu Vendor | Lanjutkan proses | Diproses | Agent IT yang berwenang pada tiket | Hambatan telah ditangani. | Tidak |
| Status penanganan aktif | Kembalikan | Perlu Perbaikan | Agent IT dari tim penanggung jawab | Pengajuan POS dengan revisi aktif. Alasan tampil kepada pelapor. | Ya |
| Status penanganan aktif | Tolak | Ditolak IT | Agent IT dari tim penanggung jawab | Pengajuan POS dengan revisi aktif. Penolakan final. | Ya |
| Perlu Perbaikan | Kirim Ulang | Menunggu Approval | Pengaju berwenang dalam cakupan tiket | Form, nomor dan bukti divalidasi ulang. Idempotency key. Revisi baru membutuhkan approval. | Tidak |
| Perlu Perbaikan | Kirim Ulang | Baru | Pengaju berwenang dalam cakupan tiket | Form, nomor dan bukti divalidasi ulang. Idempotency key. Revisi baru diteruskan langsung ke IT. | Tidak |
| Diproses | Selesaikan | Selesai | Agent IT berwenang | Solusi wajib diisi. | Tidak, solusi wajib |
| Selesai | Konfirmasi selesai | Ditutup | SO terverifikasi untuk tiket outlet, atau pelapor terverifikasi untuk tiket office | Tiket masih Selesai. Aksi SO wajib identitas dan PIN. | Tidak |
| Selesai | Laporkan masalah belum beres | Diproses | SO terverifikasi untuk outlet tiket, atau pelapor terverifikasi untuk tiket office | Tiket masih Selesai. Aksi SO wajib identitas dan PIN. Beri tahu IT, lanjutkan siklus SLA penyelesaian yang sama, dan batalkan jadwal tutup otomatis untuk penyelesaian ini. | Ya |
| Selesai | Tutup otomatis | Ditutup | Worker | Setelah 3 hari tanpa konfirmasi, sesuai aturan kalender yang disetujui. Worker memeriksa status dan versi penyelesaian yang dijadwalkan. | Tidak |
| Ditutup | Buka lagi | Dibuka Lagi | Pengaju asli yang masih berwenang atau SO terverifikasi untuk outletnya | Maksimal 7 hari dari penutupan sesuai aturan kalender yang disetujui. | Ya |
| Ditutup | Beri rating | Ditutup | SO terverifikasi untuk tiket outlet, atau pelapor terverifikasi untuk tiket office · FASE 4 | Satu rating sah per tiket. Aksi SO wajib identitas dan PIN. | Tidak |

**Approval Ditolak**, **Ditolak IT**, dan **Dibatalkan** mengakhiri pengajuan. **Ditutup** hanya dapat dibuka lagi sesuai tabel. Server menolak aksi status yang tidak tercantum. Kirim ulang mempertahankan nomor tiket, menerbitkan revisi baru, dan menjalankan kembali aturan approval berdasarkan pengirim revisi. Simpan aktor, waktu, alasan, versi, dan referensi bukti sebelum/sesudah pada audit. Mutasi status, revisi, audit, dan outbox dilakukan atomik dengan pemeriksaan versi. Tampilkan alasan di timeline dan kirim pemberitahuan tanpa detail sensitif.

Jika solusi dilaporkan belum beres saat tiket masih Selesai, server membatalkan jadwal tutup otomatis dalam transaksi perubahan status. Worker lama tidak dapat menutup tiket yang sudah kembali Diproses atau sudah memiliki penyelesaian baru. Saat IT menyelesaikan tiket lagi, jadwalkan tutup otomatis baru dari waktu penyelesaian tersebut. [Aturan penghitungan SLA](METRICS.md) membedakan jalur ini dari Ditutup → Dibuka Lagi.

## Daftar endpoint API usulan

Semua path berawalan `/api/v1`. Daftar memakai pagination dan menerapkan cakupan sebelum menghitung hasil. Operasi perubahan tiket menjalankan validasi, otorisasi, dan audit.

| Fase | Method dan path | Fungsi |
|---|---|---|
| 1 | `POST /auth/login`, `POST /auth/outlet/identify`, `POST /auth/outlet/verify-supervisor`, `POST /auth/logout`, `GET /me` | Buat sesi, identifikasi crew dengan PIN, atau verifikasi identitas dan PIN SO untuk satu tindakan dan sasaran tertentu. Pemeriksaan PIN SO menerapkan batas percobaan. `GET /me` menampilkan profil yang terverifikasi dan cakupan. |
| 1 | `GET /outlets`, `GET /departments`, `GET /categories`, `GET /subcategories/{id}/form` | Master terotorisasi dan definisi form, termasuk pilihan POS |
| 1 | `POST /ticket-drafts`, `POST /ticket-drafts/{id}/attachments`, `DELETE /ticket-drafts/{id}/attachments/{fileId}` | Sesi unggah draf dan slot bukti sebelum submit. Draf koreksi terikat ke tiket, outlet dan versi yang sedang diperbaiki. |
| 1 | `GET /tickets`, `POST /tickets`, `GET /tickets/{id}`, `PATCH /tickets/{id}` | Daftar, buat, detail, dan pembaruan field yang diizinkan. Submit wajib `Idempotency-Key`. |
| 1 | `POST /tickets/{id}/transitions`, `POST /tickets/{id}/assignments`, `POST /tickets/{id}/priority-overrides` | Ubah status, konfirmasi, reopen, assignment, dan override. Aksi atas nama SO wajib verifikasi SO yang terikat tindakan. |
| 1 | `POST /tickets/{id}/pos/reviews`, `POST /tickets/{id}/pos/resubmissions` | IT mengembalikan atau menolak dengan alasan wajib. Kirim ulang hanya dari Perlu Perbaikan setelah validasi koreksi dan wajib `Idempotency-Key`. |
| 1 | `GET /approvals?category=pos`, `POST /approvals/{id}/decisions`, `POST /approvals/{id}/assignments` | Daftar approval per area, keputusan SA yang sedang ditugaskan, dan perpindahan ke SA pengganti yang sah. Penolakan dan perpindahan manual wajib disertai alasan. |
| 1 | `GET /tickets/{id}/activity`, `GET /tickets/{id}/comments`, `POST /tickets/{id}/comments`, `POST /tickets/{id}/attachments`, `GET /attachments/{id}/content` | Timeline, komentar, catatan internal, dan akses bukti privat |
| 1 | `POST /tickets/duplicate-check`, `GET /notifications`, `PATCH /notifications/{id}` | Peringatan dua kolom nomor Void dan status baca notifikasi. Cek pembaruan menerima ID tiket yang sedang direvisi setelah pemeriksaan izin. Duplikat umum masuk FASE 2. |
| 1–3 | `GET /admin/{resource}`, `POST /admin/{resource}`, `PATCH /admin/{resource}/{id}`, `POST /admin/imports` | Konfigurasi master, user/role, kategori/form, pengingat dan pengganti SA mulai FASE 1, lalu SLA, kalender, template, dan impor CSV sesuai fase. Resource memakai daftar eksplisit. |
| 2 | `GET /tickets/{id}/sla`, `POST /tickets/{id}/acknowledgements`, `POST /tickets/{id}/links`, `POST /push-subscriptions` | Status SLA, pengakuan P1, induk-anak, dan langganan push |
| 2–4 | `GET /reports/overview`, `POST /report-exports`, `GET /report-exports/{id}` | Dashboard dasar dan ekspor laporan sesuai fase |
| 3 | `GET /service-catalog`, `GET /approvals`, `POST /approvals/{id}/decisions`, `GET /assets`, `GET /assets/{id}`, `GET /qr/{token}` | Katalog, perluasan approval untuk katalog dan biaya, aset, dan konteks QR. Keputusan SO mewajibkan verifikasi tindakan SO. |
| 3 | `GET /maintenance-schedules`, `POST /maintenance-schedules`, `GET /vendors`, `GET /contracts` | PM, vendor, dan kontrak yang bisa dikelola via admin |
| 4 | `GET /knowledge/articles`, `GET /knowledge/suggestions`, `POST /tickets/{id}/rating` | Pencarian KB, saran artikel, dan rating. Verifikasi identitas dan PIN untuk rating oleh SO. |
| 5 | `POST /tickets/{id}/links`, `GET /changes/{id}/plan`, `PUT /changes/{id}/plan`, `POST /webhooks/monitoring/{source}` | Relasi Problem, rencana Change, dan ingest alert |

Antrean agent memakai `GET /tickets` pada MVP. Kontrak lanjutan untuk filter tersimpan (`GET/POST /saved-views`), aksi massal (`POST /tickets/bulk-actions`), template balasan (`GET /reply-templates`), dan watcher (`POST /tickets/{id}/watchers`) diusulkan untuk FASE 2–3. Mutasi massal memeriksa izin dan status tiap tiket. Payload komentar menandai publik atau internal berdasarkan izin. Webhook monitoring memakai identitas sumber dan ID event untuk deduplikasi.

## Matriks role

| Role | Cakupan tiket | Tindakan yang diizinkan |
|---|---|---|
| Akun email outlet | Konteks outlet sesi untuk memilih identitas | Login memberi konteks outlet. Hak tindakan mengikuti identitas personal yang diverifikasi. |
| Crew/Kasir | Outlet sendiri setelah identifikasi crew | Buat, komentar publik, unggah foto, ikuti timeline, perbaiki dan kirim ulang pengajuan POS yang dikembalikan IT |
| Supervisor Outlet (SO) | Satu atau lebih outlet dengan penugasan aktif per outlet | Masuk dengan email outlet. Verifikasi identitas dan PIN SO untuk konfirmasi selesai, laporan belum beres, rating, atau keputusan approval SO yang ditugaskan sesuai fase. Aksi berlaku dalam cakupan outlet sesi dan tiket. |
| Supervisor Area (SA) | Outlet di area yang ditugaskan | Masuk dengan email pribadi, pantau dan eskalasi, putuskan approval POS saat ditugaskan sebagai SA utama atau pengganti aktif, ajukan atau perbaiki pengajuan dalam areanya tanpa approval tambahan |
| Karyawan Office | Tiket yang dilaporkannya | Buat insiden atau permintaan, komentar publik, unggah bukti, konfirmasi selesai atau laporkan masalah belum beres sebagai pelapor |
| Agent IT · Ops & Maintenance, Developer | Antrean tim yang ditugaskan | Triage, proses tiket, komentar, catatan internal, solusi, serta kembalikan atau tolak final pengajuan POS di antreannya dengan alasan wajib |
| Supervisor IT | Seluruh tiket tim yang dikelola | Assign dan reassign, pantau eskalasi, override prioritas dengan alasan |
| Manajemen | Semua tiket, baca saja | Dashboard, laporan, ekspor sesuai cakupan |
| Super Admin | Semua | Konfigurasi sistem, master, role, kalender, impor, pengawasan audit |

Lampiran mengikuti izin tiket dan visibilitas komentar terkait. Catatan internal dibatasi kepada petugas yang diberi kewenangan dalam cakupan tiket. Semua unduhan dan ekspor diperiksa melalui API. Keputusan approval membutuhkan assignment eksplisit. Tindakan konfirmasi, pembatalan, dan reopen mengikuti aturan workflow serta hak pemeran terkait.

## Sitemap dan wireframe teks

- **Publik** → Login → Pilih identitas outlet dan verifikasi PIN sesuai tindakan.
- **Pelapor** → Beranda → Buat Tiket → Detail dan timeline. Tautan lain menuju Katalog, Approval sesuai role, dan Knowledge Base.
- **IT** → Antrean → Detail tiket → Aset, PM, Vendor, Problem, dan Change sesuai fase.
- **Supervisor dan manajemen** → Approval sesuai role → Dashboard → Laporan.
- **Super Admin** → Pengguna dan Role, Organisasi, Kategori dan Form, SLA dan Kalender, Notifikasi, Impor, dan Audit.

| Layar | Susunan dan aksi |
|---|---|
| Login | Logo Orins, form login email, dan pesan validasi. Setelah login email outlet, pilih crew dari outlet sesi, masukkan PIN crew, lanjut ke Beranda. Aksi SO memunculkan pilihan identitas SO dan PIN khusus tindakan. SA login dengan email pribadi. |
| Beranda pelapor | Bilah aplikasi dengan logo Orins, lonceng dengan titik untuk notifikasi belum dibaca, dan tombol profil berbingkai tanpa teks. Beranda memuat daftar tiket aktif, status, dan akses KB. FAB **Buat Tiket** pada HP. Pindai QR membuka form dengan konteks outlet/aset setelah verifikasi. |
| Buat tiket | Kategori berikon → Foto → satu kalimat keluhan → Kirim. Konteks pelapor dan outlet otomatis. Form POS menampilkan picker tanggal/jam. Buka dan Tutup Menu memakai field yang sama. Pada Void, tampilkan slot bukti sesuai jenis dan alasan khusus untuk GoFood/GrabFood. Setelah submit tampil nomor tiket, status approval bila perlu, atau status antrean offline. |
| Detail tiket | Nomor, status, SLA bila tersedia, timeline, bukti, komentar, dan tindakan sesuai hak. Agent IT melihat Kembalikan dan Tolak pada status penanganan aktif. Outlet melihat alasan dan tombol Kirim Ulang hanya pada Perlu Perbaikan. Saat Selesai, tampilkan Konfirmasi selesai dan Masalah belum beres untuk pelaku yang berwenang. Minta alasan untuk Masalah belum beres. Aksi SO menampilkan dialog identitas dan PIN. |
| Antrean agent | Filter tim, area, kategori, status, prioritas. Tabel atau kanban, filter tersimpan, dan aksi massal sesuai fase. Pada layar besar, daftar dan detail berdampingan. |
| Detail aset | Identitas aset, outlet, garansi, biaya, riwayat tiket dan PM, serta aksi lapor masalah dari QR. |
| Approval | Pada FASE 1, SA melihat pengajuan POS yang menunggu keputusan, bukti, revisi, waktu tunggu, dan penugasan utama/pengganti. SA yang ditugaskan dapat menyetujui atau menolak dengan alasan wajib. Pada FASE 3, tampilkan level dan nominal jika relevan, serta dialog verifikasi SO saat SO mengambil keputusan yang ditugaskan. |
| Dashboard | Filter periode, area, outlet, tim, kategori. Kartu KPI, tren, peringkat outlet/aset, dan ekspor sesuai izin. |
| Knowledge Base | Pencarian, kategori, hasil dan artikel. Saran artikel dari judul tiket, dengan alur lapor tetap tersedia. |
| Admin | Navigasi master, tabel, form edit, pratinjau penyesuaian kategori, hasil validasi impor dan audit konfigurasi. |

Pada compact <600 px gunakan navigasi bawah dan FAB. Medium 600–839 dan expanded 840–1199 memakai rail. Large ≥1200 memakai rail diperluas dan list-detail bila sesuai. Gunakan lebar yang tersedia dengan margin rapat sesuai ukuran layar. Tiap layar memiliki skeleton, state kosong, error dengan retry, offline dengan status jelas, dan state tanpa izin. Rancang pengujian tema terang pada 360, 768, dan 1440 px.

## Risiko dan verifikasi

| Risiko | Mitigasi atau cara memverifikasi |
|---|---|
| Identitas crew tertukar pada perangkat bersama | Uji pemilihan crew, penggantian sesi, audit identitas, dan pembatasan draft antarcrew. |
| Sesi email outlet atau PIN crew disalahgunakan untuk aksi SO | Tolak aksi tanpa verifikasi identitas dan PIN SO. Uji PIN salah, SO lintas outlet, pergantian profil, replay verifikasi, penugasan dicabut, dan percobaan serentak pada tindakan yang sama. |
| Tiket, catatan internal, atau bukti POS bocor lintas outlet | Uji daftar, detail, mutasi dan unduhan dengan akun lintas outlet. Uji ekspor memakai cakupan yang sama. |
| Bukti buram, unggah terputus, atau submit terulang | Uji bukti yang bisa dibaca pada HP sasaran dan koneksi lambat. Uji setiap slot, retry, dan idempotency. |
| Approval SA, tindakan IT, atau koreksi outlet menimpa revisi lain | Uji status dan versi saat tindakan serentak, cakupan area SA dan tim IT yang ditugaskan, serta keutuhan riwayat dan alasan. |
| Approval SA tertunda saat SA tidak tersedia | Uji ambang pengingat, pengalihan kepada pengganti aktif, penolakan pengganti lintas area, jalur saat pengganti kosong, dan penghentian job setelah status/revisi berubah. Verifikasi tidak ada transisi otomatis ke Baru. |
| SLA atau laporan berubah karena kalender dan reopen | Versikan kebijakan, simpan event asli, dan uji libur, jeda, P1, dan reopen dengan contoh yang disepakati. |
| Pemberitahuan ganda atau job terlambat | Outbox, deduplikasi, retry dengan batas, dan pemeriksaan keterlambatan antrean. |
| Disk 100 GB bisa terisi oleh bukti transaksi, database, dan log | Ukur volume file dan retensi, uji daftar tiket pada konfigurasi 2 vCPU dan RAM 8 GB, serta uji restore database dan bukti dari backup di luar server. |
| Sumber master OrinsCorp berada di luar repo | Verifikasi akses dan pemilik data sebelum mengunci integrasi dan model identitas. |

Lihat [rencana fase](../PLANS.md), [pertanyaan terbuka](OPEN_QUESTIONS.md), dan [definisi KPI](METRICS.md). Lint, type check, test, dan build aplikasi mulai dapat dijalankan setelah FASE 1 menyediakan toolchain.
