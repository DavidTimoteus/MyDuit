# Perbaikan lokal menunggu audit independen — 9 Des 2026

Status: cabang lokal `lokal/perbaikan-audit-20261209`, belum commit, belum push, belum deploy.
Tujuan dokumen ini: bahan perbandingan saat hasil audit agent lain keluar.

## Skill yang dipakai

- `3595_myduit`: aturan proyek, token clay, `min-w-0`, verifikasi render.
  Catatan: skill masih menyebut repo lama dan aplikasi satu pengguna; koreksi Boss yang berlaku adalah repo `DavidTimoteus/MyDuit` dan tujuan pemakaian massal.
- `0167_firebase_firestore`: Firestore, transaksi, offline persistence.
- `0592_postgres-ops`: Postgres, constraint, RLS.
- `0051_systematic-debugging`: reproduksi dan akar masalah sebelum perbaikan.
- `0254_test-driven-development`: test gagal dulu untuk impor Supabase, restore timeout, kontrak rekening pending, dan UI.
- `2053_ui-ux-design-system`: hierarki, empty state, responsif, target sentuh.

## Referensi resmi yang dicek

- Firebase, *Access data offline*: persistence web, cache, sinkronisasi saat online, last-write-wins untuk dokumen yang sama.
  https://firebase.google.com/docs/firestore/manage-data/enable-offline
- Firebase, *Transactions and batched writes*: transaksi atomik, gagal saat offline, batch atomik.
  https://firebase.google.com/docs/firestore/enterprise/transactions
- Supabase JavaScript reference: upsert `ignoreDuplicates`, update dengan filter, multi-query bukan satu transaksi; logika multi-statement memakai database function/RPC.
  https://supabase.com/llms/js.txt
- MDN, `IDBDatabase.transaction()`: durability `strict` untuk data kritis.
  https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction
- W3C WCAG 2.5.5: target pointer 44×44 CSS px pada level AAA; minimum AA 24×24.
  https://www.w3.org/WAI/WCAG21/Understanding/target-size.html

## Temuan dan perbaikan lokal

### 1. Rekening baru lalu transaksi gagal “Rekening tidak ditemukan”

Fakta kode:

- `tambahAkun` sengaja tidak menunggu ack server agar offline tidak menggantung; ID langsung dikembalikan.
- `simpanTransaksi` memakai `runTransaction`, yang membaca dokumen rekening dari server.
- Bila `setDoc` rekening belum mendarat di server, UI lokal sudah menampilkan rekening tetapi transaksi server menolaknya.

Perbaikan:

- Registry `akunBaruPending` mencatat rekening yang belum di-ack.
- `simpanTransaksi` untuk rekening pending memakai writeBatch yang antre sesudah `setDoc` rekening dalam antrean mutasi Firestore.
- Batch tidak ditunggu ack-nya pada jalur pending; kegagalan akhir dimunculkan lewat toast.
- Kegagalan `setDoc` rekening juga dimunculkan lewat toast, tidak lagi hanya console.

Belum terbukti:

- Apakah saldo tampil Rp0 pada tes Boss berasal dari mekanisme yang sama, restore parsial, atau dokumen lain. Perlu data/console untuk membuktikan.
- Jalur edit transaksi, pindah saldo, dan bayar utang yang bergantung pada rekening pending belum semuanya dialihkan; audit perlu menilai apakah registry harus dipakai di semua jalur.

### 2. Restore Firestore menggantung

Fakta kode:

- `batch.commit()` menunggu ack server.
- Progress baru dikirim sesudah batch pertama selesai, jadi UI bisa diam di “Memulihkan…” tanpa hitungan.

Perbaikan:

- Progress awal `{done: 0, total}` dikirim sebelum commit pertama.
- Setiap tahap baca/commit restore diberi batas waktu 60 detik.
- Pesan timeout menyebut status server belum terkonfirmasi dan meminta periksa data sebelum mengulang, karena timeout UI tidak membatalkan operasi Firestore.

Belum terbukti:

- Penyebab hang tes Boss adalah kuota. Belum ada bukti Firebase Console.
- Restore multi-batch tetap tidak atomik menyeluruh.

### 3. Impor Supabase belum lengkap

Fakta kode:

- Budget dipetakan dengan `id: null`, `_urutan`, dan bulan Firestore 0–11 ditulis apa adanya. Desember menjadi `2026-11`, Januari menjadi `2026-00`.
- Jalur UI tidak mengimpor budget.
- Transaksi dimasukkan tanpa `pembayaran_utang_id`, tetapi tautan tidak dipasang ulang.

Perbaikan:

- Budget memakai UUIDv5 deterministik, bulan dikonversi 0–11 menjadi 01–12, baris invalid dibuang dan dilaporkan verifikasi.
- Orkestrasi tunggal `imporBackupKeSupabase`: akun, kategori, utang, transaksi tanpa tautan, pembayaran, budget, lalu PATCH tautan transaksi.
- Adaptor mendapat `perbaruiBaris` PATCH PostgREST dengan filter `id=eq...`.
- Kedua jalur BackupModal memakai orkestrasi yang sama.
- Test baru `imporSupabase.test.mjs` masuk `test:backup`.

Batas:

- Impor multi-tabel tetap bukan satu transaksi Postgres. Kegagalan di tengah dapat meninggalkan impor parsial, walau ID deterministik dan ignore-duplicates membuat pengulangan aman.
- Solusi cutover yang lebih kuat adalah RPC impor atomik/staging; audit perlu menilai prioritasnya.

### 4. UI web

Perbaikan:

- Tombol Tambah Utang, Cicilan, dan Piutang selalu terlihat di area utama desktop; tidak lagi hanya panel kanan `xl`.
- Menu Budget mendarat di sub-tab Budget.
- Teks kosong transaksi tidak lagi merujuk navigasi bawah.
- Opsi dropdown minimal 44px dan `scroll-padding-block` mencegah item terakhir terlihat kepotong saat scroll.
- Tagline sidebar tidak patah; email punya `title` penuh.
- Field tanggal memakai angka tabular, padding kanan, dan gap ikon lebih kecil.
- Sumbu Y grafik memakai `precision: 0` dan maksimum 5 tick untuk mengurangi label duplikat pada nilai kecil.

Belum terbukti visual:

- Overlap kartu Perkiraan Bebas Utang belum direproduksi pada viewport persis browser Boss.
- Mobile end-to-end belum diuji ulang.

## Cara membandingkan dengan audit

Untuk tiap temuan audit, tandai:

1. Sama dan sudah diperbaiki lokal.
2. Sama tetapi perbaikan lokal belum cukup.
3. Baru dan belum disentuh.
4. Bertentangan dengan bukti kode/test lokal.
5. Tidak bisa dipastikan tanpa console, data live, atau perangkat Boss.

Jangan push cabang ini sebelum perbandingan selesai dan Boss menyetujui.

## Uji runtime lokal 9 Des 2026

Metode: build lokal disajikan di `127.0.0.1:4173`, user demo lokal, Chrome headless shell, font Material Symbols disuntikkan khusus screenshot karena Google Fonts gagal lewat proxy VM.

Hasil akhir:

- Responsif 390, 768, 1024, dan 1440px: tanpa overflow horizontal.
- Web 1024px: Budget mendarat di TOTAL BUDGET; tombol Tambah Utang/Cicilan/Piutang terlihat utuh, tinggi 44px.
- Form Piutang benar-benar berjudul Tambah Piutang dan berlabel TOTAL PIUTANG.
- Kartu Perkiraan Bebas Utang tidak menimpa navigasi sidebar pada 1440px.
- Field tanggal `09/12/2026` tidak kepotong.
- Fungsional demo 24/24: pengeluaran, pemasukan, pencarian, Statistik, Budget, Rekening, buat Piutang, buat Utang, Backup, tanpa pageerror.
- Mobile 7/7: Utang, FAB tiga aksi, form Piutang, Budget, tanpa overflow/pageerror.
- `npm run check` penuh lulus sesudah perbaikan runtime.

Temuan tambahan yang diperbaiki selama loop:

1. Tagline sidebar masih kepotong pada 1024px; ukuran/tracking dikecilkan.
2. Ringkasan Pengeluaran Budget rata kanan sendiri; disamakan rata kiri.
3. Form Piutang masih berjudul Tambah Utang dan berlabel TOTAL UTANG; label, warna, dan aria sekarang mengikuti arah piutang.
4. Utang/Piutang demo yang baru disimpan tidak tampil karena daftar demo hanya dimuat sekali; sekarang ada event `myduit:utang-changed` dan daftar dimuat ulang.
5. Filter mobile belum punya Utang/Piutang; kedua chip ditambahkan.
6. Kontrak event sempat gagal karena pendengar event baru berbentuk array; pendengar dibuat eksplisit dan check penuh hijau lagi.

Batas: ini membuktikan runtime demo lokal, bukan Firestore/Supabase live, kuota, atau perangkat Boss.

## Perbandingan draf Fase 1 agent lain — 9 Des 2026

File masuk: `MyDuit-Fase-1-Skema-Postgres-RLS-RPC-Draf-untuk-Diuji.md`.
Isinya draf skema/RPC, bukan laporan audit atas perbaikan lokal UI/Firestore.
Draf TIDAK di-apply apa adanya dan TIDAK dijalankan ke Supabase nyata.

### Sama / sudah ada di skema MyDuit

- Uang `bigint`, soft-delete, `version`, RLS enable+force, policy per operasi.
- RPC `bayar_utang` atomik dan idempoten per UUID pembayaran.
- `sync_ops` ledger dan konflik version transaksi.
- Agregat bulanan dan rekonsiliasi sisa utang per utang.

### Baru dan berguna, diadaptasi ke migrasi lokal 0003

- FK komposit `(id,user_id)`: FK biasa melewati RLS, jadi transaksi pengguna B
  sebelumnya bisa menautkan akun A. Sekarang ditolak database.
- Indeks `(user_id,updated_at,id)` untuk kursor pull dan indeks FK/join.
- `sync_ops` hanya bisa dibaca klien; insert/update/delete langsung dicabut.
- `bayar_utang` menerima `base_version` opsional; konflik tidak mengubah cache.
- RPC `pindah_saldo` atomik, kunci akun urutan tetap, idempoten per op.
- Op transaksi menjaga `saldo_cache` saat tambah/edit/hapus. Sebelumnya op
  insert/edit tidak menyesuaikan saldo.
- `rebuild_sisa_utang()` mencakup utang tanpa pembayaran.
- `rekonsiliasi_saldo()` melaporkan delta transaksi vs cache per akun.
- Bulan budget dibatasi 01-12.
- FK transaksi-pembayaran dibuat deferrable.
- Grant fungsi dicabut dari `public`/`anon`, hanya `authenticated`.

File: `supabase/migrations/202612090003_pengerasan_audit.sql`.
Tes PGlite naik 11 menjadi 26 kasus, semua lulus. `npm run check` penuh lulus.
Adapter lokal ditambah `pindahSaldo` dan `baseVersion` opsional.

### Ditolak / tidak dipakai apa adanya

- Nama `rekening`, `utang.jenis`, `pihak`, `budget.jumlah/periode`, dan
  `akun_tujuan_id` tidak cocok kontrak live/impor MyDuit (`akun`,
  `arah+tipe`, `nama_pihak`, `budget.batas/bulan`, `dari_id/ke_id`).
- Draf kehilangan `potongan`, cicilan per bulan, jatuh tempo, status,
  deskripsi, `utang_id` transaksi, dan akun pembayaran.
- `kredit >= 0` dan kredit boleh lebih kecil dari kas bertentangan model
  MyDuit `kredit >= jumlah`, `potongan = kredit-jumlah`.
- Policy RLS draf hanya ditulis lengkap untuk rekening dan sync_ops; tabel
  lain diberi grant tanpa policy sehingga authenticated akan ditolak semua.
- Idempotensi draf cek-dulu-baru-eksekusi lalu catat ledger: op sama yang
  datang bersamaan bisa sama-sama lolos cek. Ledger MyDuit dicatat dulu.
- `on conflict do nothing` pada insert transaksi/pembayaran/pindah di draf
  tetap lanjut mengubah cache, sehingga ID yang sudah ada bisa dobel hitung.
- `rebuild_saldo_cache` draf hanya memperbarui akun yang punya delta dan
  mengasumsikan `saldo_awal`; data impor Boss belum tentu punya saldo awal
  sebagai transaksi, jadi rebuild otomatis bisa merusak saldo. Yang dipakai
  hanya laporan rekonsiliasi per akun.
- `rebuild_sisa_utang` draf hanya memperbarui utang yang punya pembayaran.
- Query paritas sisa utang draf memakai `HAVING` tanpa `GROUP BY` yang sah
  untuk kolom non-agregat.
- Jam server `now()::time` tidak dipakai; jam transaksi adalah jam pengguna.

### Masih pending

- Migrasi 0003 belum di-apply ke Supabase Boss dan belum push/deploy.
- Tes PGlite membuktikan Postgres lokal, bukan PostgREST/Auth/RLS cloud nyata.
- Direct CRUD authenticated masih bisa melewati RPC/version/cache; jalur impor
  masih membutuhkannya. Pengetatan penuh perlu keputusan desain cutover.
- Audit atas temuan UI/Firestore lokal belum diterima; file ini hanya draf
  skema Fase 1.

### Lanjutan yang bisa dikerjakan lokal — migrasi 0004

Boss mengonfirmasi audit masih berjalan dan meminta bagian dokumen yang perlu
diterapkan serta perbaikan lain yang bisa dilakukan dilanjutkan lokal.

- `terapkan_op` umum untuk akun/kategori/utang/budget: ledger dicatat dulu,
  payload allowlist, `user_id`/`version` payload diabaikan, konflik version,
  soft-delete. Edit total utang menjaga jumlah yang sudah terbayar.
- `tarik_perubahan` per tabel dengan kursor stabil `(updated_at,id)`, hanya
  baris pemanggil, termasuk soft-delete.
- Direct delete fisik dicabut dari `authenticated`.
- PATCH langsung tidak bisa mengubah `saldo_cache`, `sisa_cache`, `version`,
  atau `user_id`; kolom aman dan tautan impor transaksi tetap bisa.
- Trigger database menjaga `version` dan `updated_at`.
- Adapter lokal ditambah `terapkanOpUmum` dan `tarikPerubahan`.
- Tes PGlite naik menjadi 37 kasus, semua lulus.

Migrasi 0003+0004 tetap lokal: belum apply ke Supabase Boss, belum push/deploy.


## Spesifikasi Fase 2-3 masuk — 9 Des 2026

File yang diterima hanya sampai judul bagian 1, tetapi tabel temuan N-01
sampai N-14 lengkap. N-03/N-04/N-05/N-06/N-11/N-12/N-13 sudah tertutup di
branch ini. Lanjutan yang dikerjakan:

- N-01/N-02: konflik outbox persisten di IndexedDB; status `proses` dan gagal
  jaringan mempertahankan op untuk dicoba lagi.
- N-07: adapter bisa verifikasi ulang server per tabel + rekonsiliasi utang.
- N-08/N-09: transaksi tanpa akun dan nominal nol dilaporkan sebagai masalah
  impor, bukan dialihkan/dibuang diam-diam.
- N-10: helper PKCE, `expires_at`, logout, dan pembuatan profil ditambahkan.
- N-14: `.env.example` memuat backend Supabase; nilai flag divalidasi.

Belum terbukti: PKCE/Auth cloud nyata, UI staging impor, tabel baris lokal dan
sambungan penuh `db.js` ke backend Supabase, serta isi spesifikasi sesudah
bagian 1 karena file terpotong.


## Evaluasi standar 9 Des 2026

- Skill dipakai: MyDuit, Postgres ops, systematic debugging,
  test-driven development, UI/UX design system, API security, commit.
- Praktik diterapkan: Conventional Commits, RLS least-privilege, PKCE,
  idempotency, optimistic locking, CSP/header keamanan, CI otomatis.
- CSP diperketat: domain Puter lama dan localhost produksi dihapus.
- `npm audit` tidak dapat dipakai karena endpoint registry ditolak policy
  lingkungan (403), jadi kerentanan dependensi belum terbukti bersih.
- Belum ada sertifikasi/audit eksternal OWASP atau WCAG menyeluruh.
- Prompt audit ulang: `docs/PROMPT-AUDIT-MYDUIT.md`.
