# Definisi KPI usulan

Gunakan interval tanggal setengah terbuka dalam Asia/Jakarta, dari awal tanggal pertama sampai awal hari setelah tanggal terakhir. Ekspor harus menerapkan definisi, filter dan cakupan akses yang sama dengan dashboard. Tampilkan jumlah observasi untuk metrik rasio dan rata-rata. Bila pembaginya nol, tampilkan tanda em dash.

| KPI | Rumus usulan | Waktu yang menentukan periode |
|---|---|---|
| Tiket terbuka per prioritas | Jumlah tiket berstatus Baru, Ditugaskan, Diproses, Menunggu (termasuk Menunggu Approval), Dibuka Lagi, atau Perlu Perbaikan, per prioritas. Keluarkan status terminal, termasuk Approval Ditolak dan Ditolak IT. | Snapshot status/prioritas pada akhir periode |
| Kepatuhan SLA respons | Siklus SLA respons tepat waktu ÷ (tepat waktu + terlambat) × 100%. Siklus terlambat dihitung meski belum direspons. Keluarkan yang masih berjalan dalam target atau berakhir karena pembatalan atau penolakan sebelum punya hasil SLA. | Waktu respons yang memenuhi syarat atau waktu target terlewati, mana yang menentukan hasil pertama |
| Kepatuhan SLA selesai | Rumus kepatuhan yang sama untuk siklus penyelesaian. Approval Ditolak dan Ditolak IT tidak menghasilkan penyelesaian. Pelanggaran yang sudah terjadi tetap dihitung. Catat hasil per siklus agar reopen tidak menghapus pelanggaran lama. | Waktu selesai yang memenuhi syarat atau waktu target terlewati, mana yang menentukan hasil pertama |
| Rata-rata waktu respons | Total durasi kalender sejak pembuatan sampai tanggapan publik pertama oleh agent, dibagi tiket yang sudah direspons. | Waktu respons pertama |
| Rata-rata waktu penyelesaian | Total durasi kalender sejak siklus masuk pekerjaan (pembuatan atau reopen) hingga Selesai, dibagi jumlah siklus selesai. | Waktu Selesai |
| Umur backlog | Untuk setiap tiket terbuka, selisih waktu snapshot dan waktu tiket dibuat. Tampilkan median dan kelompok umur dengan batas yang disepakati. | Snapshot akhir periode |
| Reopen rate | Jumlah tiket kohor penutupan yang dibuka lagi dalam jendela 7 hari ÷ jumlah tiket berbeda yang ditutup pada periode tersebut × 100%. Hitung satu kali per tiket. Tandai kohor sementara jika jendela observasi masih terbuka. | Waktu penutupan tiket dalam kohor |
| Rating kepuasan | Jumlah nilai rating sah ÷ jumlah rating sah. | Waktu pengiriman rating |
| 10 outlet paling bermasalah | Urutkan outlet berdasarkan jumlah tiket Insiden berbeda, kecualikan tiket dibatalkan dan gunakan ID outlet untuk urutan stabil jika seri. | Waktu pembuatan tiket |
| 10 aset paling bermasalah | Rumus yang sama, dikelompokkan menurut aset yang terkait dengan insiden. | Waktu pembuatan tiket |
| Biaya perbaikan per outlet | Jumlah biaya perbaikan aktual yang tercatat pada tiket outlet, satu kali per tiket dan dipisahkan per mata uang bila diperlukan. | Waktu biaya dicatat atau dikoreksi. Ekspor memasukkan koreksi sebagai selisih. |
| Void per outlet dan jenis | Jumlah pengajuan Void berbeda per outlet dan jenis Void. Hitung setiap tiket sekali meski dikirim ulang. Keluarkan yang dibatalkan. Bedakan status hasil agar volume pengajuan yang ditolak tidak terbaca sebagai Void yang berhasil diselesaikan. | Waktu pembuatan tiket, status pada akhir periode |
| Hasil akhir pengajuan POS | Jumlah tiket Void, Buka Menu, dan Tutup Menu per hasil akhir, dengan Approval Ditolak dan Ditolak IT sebagai kategori tersendiri. Kelompokkan juga berdasarkan outlet atau kanal bila relevan. | Waktu transisi ke status terminal |
| Pengajuan POS dikembalikan | Jumlah transisi ke Perlu Perbaikan oleh IT. Setiap pengembalian dihitung sebagai kejadian, walau satu tiket dikembalikan lebih dari sekali. | Waktu IT mengembalikan pengajuan |

Filter umum mencakup area, outlet, tim, dan kategori. Untuk metrik historis, usulan awal adalah menggunakan dimensi tiket pada event atau snapshot yang dipakai metrik agar pemindahan tim dan perubahan master tidak menggeser angka lama. Jam SLA mengikuti kalender dan jeda yang berlaku pada tiket. Untuk pengajuan POS, waktu Menunggu Approval dan Perlu Perbaikan tidak menambah jam SLA. Keputusan SA bukan respons IT. Kirim ulang dari Perlu Perbaikan tetap satu tiket dan tidak dihitung sebagai reopen. Rata-rata durasi kalender ditampilkan sebagai metrik terpisah dari jam SLA.
