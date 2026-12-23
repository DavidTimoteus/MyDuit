# Rancangan Migrasi MyDuit ke Supabase

Status per 9 Des 2026 malam: kode cutover di branch `feat/cutover-supabase`
di belakang flag `VITE_BACKEND=supabase`; migrasi 0004–0036 sudah terpasang di
proyek Supabase produksi dan `npm run test:platform` membuktikan anon ditolak
di semua tabel/RPC, termasuk insert/update/delete langsung (F-03), dan
provider Google OAuth Supabase Auth sudah aktif (`npm run test:platform`
lulus penuh 9 Des 2026 20:56 WIB; cek JWT user nyata dilewati karena
`SUPABASE_TEST_JWT` tidak diisi). Konfigurasi URL Auth terverifikasi di
dashboard 9 Des 2026 21:27 WIB: Site URL `https://myduit001.web.app`,
Redirect URLs produksi `https://myduit001.web.app/**` plus preview
`https://myduit001--cutover-supabase-st25qqq7.web.app/**` (kedaluwarsa
2026-12-16) — callback PKCE tidak jatuh ke Site URL bawaan. Login Google
nyata di preview terverifikasi 9 Des 2026 malam: callback kembali ke
preview, sesi bertahan, aplikasi lolos gerbang login dan data
akun/kategori/transaksi tampil. Script `deploy:cutover` menyetel
`VITE_BACKEND=supabase` + `npm run check` sebelum deploy hosting, dan
build mode Supabase tidak lagi membundel SDK Firebase (alias stub
gagal-keras). Produksi LIVE Supabase sejak 9 Des 2026 23:11 WIB
(deploy `d5fed2c`, perbaikan panel `00b70e6` di-redeploy; login Google
produksi + data + panel kanan terverifikasi cocok dengan data utama;
perbaikan OCR/UI `7490a21` di-redeploy live 9 Des 2026 23:33 WIB,
bundel live cocok dengan bundel lokal).
Belum publik massal. Impor ulang backup bersih di preview berhasil 9 Des 2026
23:07 WIB sesudah migrasi 0032/0033: "Impor Supabase selesai: 458
transaksi, 4 budget. Verifikasi server cocok." (akun 7, kategori 87,
utang 12, pembayaranUtang 11, mutasiLog 71; dua pembayaran bermasalah
diarahkan ke Seabank sesuai pilihan Boss).
Temuan audit F-02 (saldo impor dibangun ulang server), F-03 (insert/
update/delete langsung tertutup), F-04 (uji platform PostgREST nyata,
anon + JWT palsu ditolak), F-06 (rekonsiliasi drift konflik), F-07
(operasi multi-baris atomik), F-09 (sesi/logout global), F-10 (staging
impor memblokir), F-11 (CI firestore rules + PGlite), F-12 (peringatan
belum sync di laporan/PDF/statistik), dan F-14 (copy/privacy Supabase)
sudah tertutup di kode + tes; F-13 (Supabase Pro) hanya saat go-public
dengan persetujuan biaya Boss.
Uji konflik dua sesi aman tanpa data Boss lulus di PGlite
(`supabase/tests/uji-skema.mjs` 236/236: edit-vs-edit, hapus-vs-edit,
bayar cicilan sama = satu ok, satu konflik, cache berubah tepat
sekali) + kontrak UI konflik manual di Periksa Data.
Belum terbukti/selesai: uji konflik dua perangkat/sesi nyata bersamaan
(termasuk pop-up konflik end-to-end dan RLS dua JWT user nyata) dan
keputusan biaya Supabase Pro saat go-public (F-13, butuh persetujuan
Boss; Boss memutuskan tetap Free sampai mendekati batas).
Consent screen Google sudah In production sejak 10 Des 2026 dini hari
WIB (branding + homepage/privacy/terms terisi, terverifikasi di
dashboard Google Cloud).
Tooling RLS dua JWT siap di `supabase/tests/uji-platform.mjs`: isi
`SUPABASE_TEST_JWT` + `SUPABASE_TEST_JWT_2` dari dua akun berbeda lalu
`npm run test:platform` membuktikan tiap token hanya melihat baris
`user_id` miliknya di 8 tabel (baca saja, isi data tidak dicetak).
Tanpa dua token itu cek dilewati dan tetap dilaporkan belum terbukti;
token palsu terbukti ditolak 401 di semua cek tersebut.
Migrasi 0039 (penanda batch 0037 + hapus khusus tuntas 0038) menutup
celah bukti F-04: 0037/0038 tidak memperbarui `penanda_migrasi`
(versi tetap 36), jadi uji platform via JWT belum bisa membuktikan
keduanya terpasang. Sesudah 0039 terpasang di produksi, penanda
versi >= 39 + `batch_ops_0037` + `hapus_khusus_tuntas_0038` wajib
true di `npm run test:platform` bila `SUPABASE_TEST_JWT` diisi.
Migrasi 0040 mengganti frasa konfirmasi hapus semua data ke satu frasa
baku `DELETE ALL DATA` untuk kedua bahasa UI (penanda versi 40 +
`konfirmasi_hapus_0040`); server masih menerima frasa lama persis
selama transisi cache PWA lama dan Edge Function hapus-akun lama, dan
frasa lama baru boleh dicabut sesudah keduanya wajar habis/terbukti
ter-deploy (detail di kepala migrasi). Gerbang klien tetap 36. Urutan
deploy: migrasi 0040 dulu, lalu Edge Function hapus-akun, lalu klien.
Migrasi 0041 menambah kolom `utang.tgl_diberikan` (tanggal piutang
diberikan, penanda versi 41 + `tgl_diberikan_0041`); piutang lama dan
utang/cicilan tetap null. Urutan deploy: migrasi 0041 dulu, baru klien
form tanggal diberikan — klien baru yang duluan hanya kehilangan
tanggalnya di server, sinkronisasi tidak terganggu. Gerbang klien
tetap 36.
Migrasi 0042 memulihkan enam field bukti penanda yang hilang di
produksi karena 0041 diterapkan lewat SQL salinan manual tanpa
komentar penanda di dalam `terapkan_op`/`impor_baris` (penanda versi
42 + `penanda_bukti_0042`); tanpa perubahan perilaku/data. Terapkan
file migrasi UTUH apa adanya, jangan salin manual.
Verifikasi ulang 10 Des 2026 01:01 WIB di HEAD `b6e9d7a` (sesudah
pengerasan keamanan dan remediasi dependensi rentan):
`VITE_BACKEND=supabase npm run check` lulus (termasuk lint + build,
bundel utama `index-QuMQr6FJ.js` 110,26 kB) dan `npm run test:platform`
lulus — anon ditolak di semua tabel/RPC dan insert/update/delete
langsung (F-03), JWT palsu ditolak, Google OAuth aktif; cek JWT user
nyata dilewati (`SUPABASE_TEST_JWT` tidak diisi), jadi RLS dua JWT
nyata dan konflik dua perangkat nyata tetap belum terbukti.
`npm audit --omit=dev` tidak bisa jalan (403 dari registry), jadi
kebersihan dependensi belum terbukti lewat jalur itu.
Migrasi 0034 (audit keamanan, purge soft-delete, batas op) terpasang di
produksi 10 Des 2026 dini hari WIB ("Success. No rows returned" di SQL
Editor; fungsi purge tidak dijalankan). Uji platform kini juga memeriksa
penanda 0034: RPC `purge_soft_delete` dan tabel `audit_keamanan` ada di
server dan anon ditolak di keduanya; uji platform lulus ulang sesudahnya.
Migrasi 0035 (jam bayar cicilan) dan 0036 (guard saldo tidak minus)
terpasang di produksi 10 Des 2026 dini hari WIB ("Success. No rows
returned" di SQL Editor) dan ter-merge ke main (PR #18/#20; main
`254f321` sesudah PR #21/#22). Verifikasi ulang 10 Des 2026 04:11 WIB:
`VITE_BACKEND=supabase npm run check` lulus dan `npm run test:platform`
lulus 52 cek termasuk penanda kolom 0035 `pembayaran_utang.jam` ada di
server dan anon ditolak; cek penanda JWT kini menuntut
`penanda_migrasi` versi >= 36 + `jam_bayar_cicilan` +
`guard_saldo_tidak_minus`, tetapi tetap belum terbukti sampai
`SUPABASE_TEST_JWT` (+ `_2` untuk RLS dua user) diisi token nyata.
Konflik dua perangkat nyata dan F-13 (Pro saat go-public, persetujuan
biaya Boss) juga tetap belum selesai.
Verifikasi ulang 10 Des 2026 07:27 WIB di main `67c448c` (PR #25/#26):
`VITE_BACKEND=supabase npm run check` lulus (lint + build, bundel utama
`index-spLS5Sbp.js` 111,05 kB) dan `npm run test:platform` lulus 52 cek —
anon ditolak semua tabel/RPC termasuk insert/update/delete langsung
(F-03), JWT palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS
dua JWT tetap dilewati karena token uji tidak diisi.
Verifikasi ulang 10 Des 2026 08:26 WIB di main `fe0b91b` (PR #27/#28):
`VITE_BACKEND=supabase npm run check` lulus (bundel utama
`index-D-WOjXsJ.js` 111,01 kB) dan `npm run test:platform` lulus — anon
ditolak semua jalur termasuk insert/update/delete langsung (F-03), JWT
palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap
dilewati karena token uji tidak diisi.
Verifikasi ulang 10 Des 2026 09:06 WIB di main `7e6d722` (PR #29):
`VITE_BACKEND=supabase npm run check` lulus (bundel utama
`index-gfo0e_Bw.js` 111,08 kB) dan `npm run test:platform` lulus — anon
ditolak semua jalur termasuk insert/update/delete langsung (F-03), JWT
palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap
dilewati karena token uji tidak diisi.
Verifikasi ulang 10 Des 2026 09:21 WIB di main `05cce09` (PR #30):
`VITE_BACKEND=supabase npm run check` lulus (bundel utama
`index-B379OJvA.js` 111,17 kB) dan `npm run test:platform` lulus — anon
ditolak semua jalur termasuk insert/update/delete langsung (F-03), JWT
palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap
dilewati karena token uji tidak diisi.
Verifikasi ulang 10 Des 2026 09:58 WIB di main `ef7eebf` (PR #32):
`VITE_BACKEND=supabase npm run check` lulus (bundel utama
`index-B4OK1fuQ.js` 111,26 kB) dan `npm run test:platform` lulus — anon
ditolak semua jalur termasuk insert/update/delete langsung (F-03), JWT
palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap
dilewati karena token uji tidak diisi. Auth settings produksi dicek:
email signup aktif tetapi `mailer_autoconfirm=false` dan anonymous
sign-in mati, jadi JWT uji tidak bisa dibuat tanpa akun + konfirmasi
inbox nyata — tidak dibuat sepihak di produksi.
Verifikasi ulang 10 Des 2026 10:11 WIB di main `eef2ac9` (PR #33,
halaman Konflik Sinkronisasi + urutan rekening + aksi web):
`VITE_BACKEND=supabase npm run check` lulus (termasuk
`test:konflik-urutan` konflikInfo/urutanRekening dan supabaseKonflik;
bundel utama `index-BVi1IadB.js` 116,19 kB) dan
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti (halaman konflik baru teruji kontrak/unit, bukan dua sesi
nyata bersamaan).
Verifikasi ulang 10 Des 2026 11:10 WIB di main `c89e488` (PR #34/#35/#36,
drag motion, audit visual, kurs intraday):
`VITE_BACKEND=supabase npm run check` lulus (bundel utama
`index-B56i2pn0.js` 116,34 kB) dan `npm run test:platform` lulus — anon
ditolak semua jalur termasuk insert/update/delete langsung (F-03), JWT
palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap
dilewati karena token uji tidak diisi, dan konflik dua perangkat nyata
end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 11:31 WIB di main `abfe62f` (PR #37,
kunci pola 3×3 selain PIN): `VITE_BACKEND=supabase npm run check` lulus
(termasuk `test:applock` 11 kasus, offline/konflik/a11y, lint 0 error,
bundel utama `index-UO-jJO5O.js` 121,45 kB) dan `npm run test:platform`
lulus — anon ditolak semua jalur termasuk insert/update/delete langsung
(F-03), JWT palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS
dua JWT tetap dilewati karena token uji tidak diisi, dan konflik dua
perangkat nyata end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 11:46 WIB di main `6c24025` (PR #38,
protobufjs dinaikkan ke 7.6.6 menjawab Dependabot): `VITE_BACKEND=supabase
npm run check` lulus (bundel utama `index-UO-jJO5O.js` 121,45 kB) dan
`npm run test:platform` lulus — anon ditolak semua jalur (F-03), JWT palsu
ditolak, Google OAuth aktif. `npm audit` ditolak policy registry
(policy_denied), jadi audit dependensi lokal belum terbukti. JWT user nyata,
RLS dua JWT, dan konflik dua perangkat nyata tetap belum terbukti.
Verifikasi ulang 10 Des 2026 12:12 WIB di main `7e42e5a` (PR #39/#40,
pola kunci smooth + responsif): `VITE_BACKEND=supabase npm run check`
lulus (bundel utama `index-CPjbwBNo.js` 123,41 kB) dan
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti.
Verifikasi ulang 10 Des 2026 12:36 WIB di main `dd251b1` (PR #41/#42,
pola canvas + sync paralel/cache gerbang migrasi): `VITE_BACKEND=supabase
npm run check` lulus (bundel utama `index-DlgmD51o.js` 123,76 kB) dan
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti.
Verifikasi ulang 10 Des 2026 12:51 WIB di main `05e9175` (PR #43,
batch op outbox migrasi 0037): `VITE_BACKEND=supabase npm run check`
lulus (bundel utama `index-BZFVaJPT.js` 124,93 kB) dan
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03) dan RPC `terapkan_ops_batch`
0037, JWT palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS
dua JWT tetap dilewati karena token uji tidak diisi, dan konflik dua
perangkat nyata end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 13:11 WIB di main `5de5d20` (PR #44,
OCR offline): `VITE_BACKEND=supabase npm run check` lulus (bundel
utama `index-DNu5UT-L.js` 124,93 kB) dan `npm run test:platform`
lulus — anon ditolak semua jalur termasuk insert/update/delete
langsung (F-03) dan RPC `terapkan_ops_batch` 0037, JWT palsu ditolak,
Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap dilewati
karena token uji tidak diisi, dan konflik dua perangkat nyata
end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 14:36 WIB di main `f42e6dc` (PR #45,
OCR keterangan): `VITE_BACKEND=supabase npm run check` lulus (bundel
utama `index-DfySdad3.js` 124,93 kB) dan `npm run test:platform`
lulus — anon ditolak semua jalur termasuk insert/update/delete
langsung (F-03) dan RPC `terapkan_ops_batch` 0037, JWT palsu ditolak,
Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap dilewati
karena token uji tidak diisi, dan konflik dua perangkat nyata
end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 15:43 WIB di main `f654e79` (PR #46,
OCR stresstest): `VITE_BACKEND=supabase npm run check` lulus (bundel
utama `index-K0FIaOJy.js` 124,93 kB) dan `npm run test:platform`
lulus 53 cek — anon ditolak semua jalur termasuk insert/update/delete
langsung (F-03) dan RPC `terapkan_ops_batch` 0037, JWT palsu ditolak,
Google OAuth aktif; JWT user nyata dan RLS dua JWT tetap dilewati
karena token uji tidak diisi, dan konflik dua perangkat nyata
end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 17:16 WIB di main `cd8c8bb` (PR #47,
OCR anti-garble): `VITE_BACKEND=supabase npm run check` lulus (bundel
utama `index-CgnDWe57.js` 124,93 kB) dan `npm run test:platform`
lulus — anon ditolak semua jalur termasuk insert/update/delete
langsung (F-03), JWT palsu ditolak, Google OAuth aktif; JWT user
nyata dan RLS dua JWT tetap dilewati karena token uji tidak diisi,
dan konflik dua perangkat nyata end-to-end tetap belum terbukti.
Verifikasi ulang 10 Des 2026 19:36 WIB di main `cd8c8bb`: migrasi 0037
batch ops terpasang produksi dan uji platform lulus ulang (anon + JWT
palsu ditolak, Google OAuth aktif; JWT nyata dilewati). Uji PGlite
`uji-skema.mjs` 261/261, termasuk 8 cek baru batch 0037: batch ulang
tidak menggandakan saldo, konflik base_version + op racun di tengah
batch tidak menggagalkan op tetangga (hasil ok,konflik,tidak_valid,ok),
batch >100 op dan bukan array ditolak, batch user B atas data A tidak
ada yang ok dan tidak mengubah data A, anon ditolak memanggil batch.
Ini bukti simulasi dua sesi di Postgres lokal, BUKAN uji dua perangkat
nyata — yang terakhir tetap belum terbukti.
Verifikasi ulang 10 Des 2026 20:28 WIB di main `00aeb2e` (PR #48,
tes batch konflik 0037 ter-merge): `VITE_BACKEND=supabase npm run check`
lulus (bundel utama `index-CgnDWe57.js` 124,93 kB),
`node supabase/tests/uji-skema.mjs` 261/261, dan
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti.
Verifikasi ulang 10 Des 2026 20:57 WIB di main `fc5c816` (PR #49–#51,
piutang sumber dana + konflik pakai versi saya + migrasi 0038 hapus
khusus tuntas terpasang produksi): `npm run test:platform` lulus —
anon ditolak semua jalur termasuk insert/update/delete langsung
(F-03), JWT palsu ditolak, Google OAuth aktif; JWT user nyata dan RLS
dua JWT tetap dilewati karena token uji tidak diisi, dan konflik dua
perangkat nyata end-to-end tetap belum terbukti. `npm run check` tidak
diulang run ini (RAM tersedia ±576 MB); bukti check/e2e PR #49–#51 ada
di laporan merge-nya.
Verifikasi ulang 10 Des 2026 23:11 WIB di main `2fe0de1` (PR #52,
penanda migrasi 0039 batch + hapus tuntas terpasang produksi 22:47 WIB):
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi (penanda 0039 via JWT karena itu belum terbukti dari uji
platform; bukti apply-nya hasil SQL Editor), dan konflik dua perangkat
nyata end-to-end tetap belum terbukti. `npm run check` tidak diulang
run ini (RAM tersedia ±971 MB); bukti check PR #52 ada di laporan
merge-nya.
Temuan 10 Des 2026 23:26 WIB (OWASP least privilege): `/auth/v1/settings`
produksi menunjukkan provider email AKTIF dan signup tidak dimatikan
(`disable_signup=false`, `mailer_autoconfirm=false`), padahal klien hanya
login Google PKCE (`src/lib/supabaseAuth.js`). Akun email hasil signup API
tetap terisolasi RLS, tetapi permukaan auth lebih lebar dari kebutuhan.
Rekomendasi: matikan provider email di dashboard Supabase Auth bila login
email memang tidak direncanakan — keputusan + aksi dashboard Boss.
`npm run test:platform` run ini lulus ulang di main `2fe0de1`.
Verifikasi ulang 11 Des 2026 00:56 WIB di main `2fe0de1`:
`npm run test:platform` lulus — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti. Provider email produksi masih aktif (`email=true`,
`disable_signup=false`, `mailer_autoconfirm=false`) — rekomendasi
mematikannya tetap menunggu keputusan + aksi dashboard Boss.
`npm run check` tidak diulang run ini (RAM tersedia ±331 MB); bukti
check PR #52 ada di laporan merge-nya.
Verifikasi ulang 11 Des 2026 05:56 WIB di main `2fe0de1`:
`npm run test:platform` lulus ulang — anon ditolak semua jalur termasuk
insert/update/delete langsung (F-03), JWT palsu ditolak, Google OAuth
aktif; JWT user nyata dan RLS dua JWT tetap dilewati karena token uji
tidak diisi, dan konflik dua perangkat nyata end-to-end tetap belum
terbukti. `npm run test:backup` lulus (13 berkas: impor/backup Supabase,
konflik, hapus, drill cadangan) dan `npm run test:offline` lulus
(syncBatch 250 op 3 batch). Cabang `test/rls-dua-jwt` sudah usang — uji
dua JWT sudah ada di main dan cabangnya tertinggal penanda 0035/0037,
jadi tidak ada yang perlu di-merge. Tidak ada perubahan `src/` antara
merge PR #51 (`fc5c816`, bundle live `index-ioHtcOeC.js`) dan main
`2fe0de1`, jadi build live tetap current untuk main; nama bundle live
tidak dicek ulang run ini (pembaca halaman tidak menampilkan src script).
Provider email produksi masih aktif — rekomendasi mematikannya tetap
menunggu keputusan + aksi dashboard Boss. `npm run check` penuh tidak
diulang run ini (RAM tersedia ±357 MB); bukti check PR #52 ada di
laporan merge-nya.
Tujuan akhir MyDuit adalah dipakai banyak orang; versi Firestore dipertahankan
sebagai rilis unduhan pribadi/testing.

## Prinsip

1. Versi Firestore dibekukan sebagai tag + GitHub Release berisi aset build
   (zip `dist`) sebelum migrasi dimulai, supaya selalu bisa diunduh ulang.
2. Migrasi tidak mengubah perilaku pengguna: offline mencatat seharian lalu
   sinkron, konflik dimunculkan ke pengguna, tidak ada hapus otomatis.
3. Data keuangan tidak boleh hilang/dobel: setiap tulisan punya ID klien
   (UUID) dan operasi idempoten.
4. Saldo dan sisa utang dihitung dari transaksi/pembayaran (sumber kebenaran),
   bukan disimpan sebagai angka yang bisa menyimpang; kolom saldo hanya cache
   yang bisa dibangun ulang.

## Skema Postgres

Semua tabel punya `id uuid primary key` (dibuat klien), `user_id uuid`
referensi `auth.users`, `created_at`, `updated_at`, `deleted_at` (soft delete),
`version int` untuk deteksi konflik.

- `akun` (nama, tipe, saldo_awal, mata_uang)
- `kategori` (nama, jenis, ikon, warna)
- `transaksi` (jenis, jumlah, tanggal, jam, akun_id, dari_id, ke_id,
  kategori_id, utang_id, pembayaran_utang_id, catatan, kurs_snapshot jsonb)
- `utang` (arah utang/piutang, nama_pihak, deskripsi, total, tipe,
  cicilan_per_bulan, tgl_jatuh_tempo, status)
- `pembayaran_utang` (utang_id, transaksi_id, akun_id, jumlah, kredit,
  potongan, tanggal)
- `budget` (kategori_id, bulan, tahun, batas) unik per user+kategori+bulan+tahun
- `mutasi_log` (transaksi_id, aksi, detail jsonb)
- `profil` (nama, mata_uang_dasar, pengaturan jsonb)

Indeks: `(user_id, tanggal desc)` di transaksi, `(user_id, deleted_at)` di
semua tabel, foreign key terindeks.

## Keamanan (RLS)

- RLS aktif di semua tabel publik, tanpa pengecualian.
- Empat policy per tabel untuk role `authenticated`:
  `using ((select auth.uid()) = user_id)` dan
  `with check ((select auth.uid()) = user_id)`.
- Role `anon` tidak punya akses tabel sama sekali.
- Service role key hanya di server/CI, tidak pernah di klien.
- Tes RLS otomatis: dua pengguna uji, pastikan A tidak bisa membaca/menulis
  baris B lewat API langsung.

## Offline sync

Supabase tidak punya offline bawaan. Dua kandidat:

1. **PowerSync** (rekomendasi utama): mesin sync produksi untuk
   Postgres/Supabase, data lokal SQLite di perangkat, tulisan antre lokal lalu
   diunggah lewat endpoint sendiri, partial sync per pengguna. Kekurangan:
   layanan tambahan (cloud berbayar per GB tersinkron, atau self-host).
2. **Outbox buatan sendiri + Dexie/IndexedDB**: tanpa layanan tambahan.
   Klien menulis ke IndexedDB + antrean operasi; saat online, operasi dikirim
   berurutan ke Supabase (upsert idempoten per UUID), lalu tarik perubahan
   sejak `updated_at` terakhir. Konflik: `version` tidak cocok = konflik,
   dimunculkan ke pengguna lewat pop-up Periksa Data yang sudah ada.
   Kekurangan: semua kasus tepi (retry, urutan, hapus, jam perangkat) tanggung
   jawab sendiri.

Keputusan diambil sesudah prototipe kecil keduanya diuji dengan skenario:
offline seharian, dua perangkat mengubah transaksi sama, hapus vs edit,
restore backup saat offline.

Aturan konflik keuangan:
- Tambah transaksi tidak pernah konflik (UUID unik).
- Edit vs edit: pengguna memilih, tidak ada last-write-wins diam-diam untuk
  nominal/tanggal/akun.
- Hapus vs edit: dimunculkan sebagai konflik.
- Pembayaran utang: transaksi + pembayaran satu operasi atomik di server
  (fungsi Postgres/RPC), idempoten per UUID pembayaran.

## Auth

Supabase Auth dengan Google OAuth (pengguna lama) + email. UID baru; pemetaan
data lama lewat file backup, bukan migrasi akun otomatis.

## Migrasi data pengguna

1. Pengguna export backup JSON dari versi Firestore (sudah ternormalisasi).
2. Versi Supabase mengimpor format backup yang sama: ID lama dipetakan ke UUID
   baru secara deterministik (UUIDv5 dari ID lama) supaya impor ulang tidak
   dobel.
3. Verifikasi sesudah impor: jumlah baris per tabel, total pemasukan/
   pengeluaran, saldo per akun, sisa utang — dibandingkan dengan backup.
4. Baru sesudah cocok, data dianggap pindah.

## Tahapan

1. Bekukan versi Firestore: tag `v2.3.0-firestore`, GitHub Release + aset
   zip build + catatan cara menjalankan.
2. Cabang `supabase`: skema SQL + RLS + tes RLS.
3. Lapisan data baru di belakang antarmuka yang sama (`src/lib/db.js`
   diganti implementasi, pemanggil tidak berubah).
4. Prototipe offline (PowerSync vs outbox), pilih berdasarkan tes skenario.
5. Impor backup + verifikasi angka.
6. Uji ketat: offline, konflik, RLS, restore, hapus akun (benar-benar
   menghapus baris pengguna), beban banyak pengguna.
7. Rilis: PWA dulu, lalu bungkus untuk Play Store/App Store bila stabil.
   Kebijakan privasi dan penghapusan akun wajib sebelum listing.

## Biaya skala

- Supabase gratis: 500 MB database, proyek pause setelah seminggu tidak
  aktif — hanya untuk pengembangan.
- Produksi publik: paket berbayar Supabase (mulai sekitar $25/bulan) +
  PowerSync bila dipilih. Biaya tumbuh mengikuti ukuran database dan
  komputasi, bukan per dokumen dibaca seperti Firestore.

## Detail dan risiko (ditambah 9 Des 2026)

Dokumen ini rancangan tingkat arsitektur, bukan spesifikasi final. Risiko
cacat belum bisa dinyatakan di bawah 0,5%: angka itu hanya bermakna sesudah
prototipe offline, tes RLS, dan uji impor dijalankan. Yang belum diputuskan:
PowerSync vs outbox, biaya PowerSync pada skala target, pemetaan field backup
lama satu per satu, dan perilaku multi-mata-uang di skema baru.

### Kendala skema

- `transaksi.jumlah > 0`, `jenis` hanya pemasukan/pengeluaran/pindah saldo.
- Pindah saldo wajib `dari_id` dan `ke_id` berbeda; jenis lain wajib `akun_id`.
- `pembayaran_utang.kredit >= jumlah`, `potongan = kredit - jumlah`.
- Foreign key `on delete restrict` untuk akun/kategori yang dipakai transaksi;
  penghapusan pengguna menghapus semua barisnya (`on delete cascade` dari
  `auth.users`).
- Uang disimpan `bigint` satuan terkecil mata uang dasar; kurs snapshot jsonb
  hanya untuk tampilan, tidak mengubah nominal dasar.

### Protokol sync outbox (bila dipilih)

1. Setiap mutasi lokal menulis baris + operasi antrean dalam satu transaksi
   IndexedDB, dengan `op_id` UUID dan `base_version`.
2. Pengiriman berurutan per pengguna; server menerapkan upsert idempoten
   berdasarkan `op_id` (tabel `sync_ops` unik), jadi retry tidak dobel.
3. Server menolak operasi bila `version` baris berubah sejak `base_version`
   untuk field keuangan; klien menandai konflik untuk diputuskan pengguna.
4. Tarik perubahan memakai kursor `updated_at + id` dari server, bukan jam
   perangkat.
5. Antrean yang gagal permanen (validasi) berhenti dan dimunculkan, tidak
   dibuang diam-diam.

### Matriks tes wajib sebelum rilis publik

- Offline: catat/edit/hapus/tambah rekening/tambah utang/bayar cicilan,
  lalu online; hasil server sama persis dengan lokal.
- Dua perangkat: edit nominal sama, hapus vs edit, bayar cicilan bersamaan.
- RLS: pengguna A mencoba baca/tulis/hapus baris B lewat API langsung;
  anon ditolak semua tabel.
- Impor backup: file lama, file rusak, impor dua kali, angka verifikasi cocok.
- Hapus akun: semua baris hilang, login ulang mulai kosong.
- Beban: 1.000 pengguna simulasi mencatat bersamaan; latensi dan biaya dicatat.
- Pemulihan: database di-backup dan di-restore ke proyek kosong, app jalan.

### Kriteria selesai

Migrasi dianggap siap hanya bila seluruh matriks tes lulus, audit independen
tidak menemukan temuan kritis terbuka, dan versi Firestore sudah terbit
sebagai GitHub Release dengan aset yang terverifikasi bisa dijalankan.

## Jalur gratis (keputusan Boss, 9 Des 2026)

Sebisa mungkin gratis. Konsekuensinya:

- Offline memakai outbox buatan sendiri + IndexedDB (Dexie), bukan PowerSync
  berbayar. PowerSync hanya bila outbox terbukti tidak cukup dan Boss setuju.
- Pengembangan dan pengujian di Supabase gratis; sadar batasnya: 500 MB,
  proyek pause setelah seminggu tidak aktif.
- Hosting PWA tetap Firebase Hosting gratis atau GitHub Pages; rilis versi
  Firestore lewat GitHub Releases (gratis).
- OCR tetap lokal Tesseract/Gundam dan Gemini BYOK, tanpa layanan berbayar.
- Biaya baru hanya dipertimbangkan saat pengguna nyata membuat tier gratis
  tidak cukup, dan harus disetujui Boss dulu.

## Peta skill untuk migrasi dan pemakaian massal

Dicari dengan kata luas + regex nama (9 Des 2026):

- Skema dan database: `0592_postgres-ops`, `1999_supabase-mcp`,
  `3880_atlas` (migrasi skema berversi).
- Migrasi dan porting: `0579_migrate-ops`, `0848_codebase-porting`,
  `0652_deprecation-and-migration`.
- App mobile dan PC: `0847_app-development` (PWA, Capacitor/Flutter,
  mobile-first), `3674_native-feel-cross-platform-desktop` (desktop),
  `2354_mobile-security-coder`, `1739_ios-security`.
- Auth dan privasi banyak pengguna: `0534_auth-ops`,
  `3154_performing-privacy-impact-assessment`,
  `2911_implementing-gdpr-data-protection-controls`.
- Rilis dan deploy: `0664_git-deploy-workflow` (MyDuit),
  `1575_deployment-checklist-generator`, `1915_release-automation-builder`.
- Tes: `0254_test-driven-development`.

Sinkron mobile dan PC memakai outbox yang sama: database lokal per perangkat
(IndexedDB di PWA, SQLite/IndexedDB di bungkus Capacitor/Tauri), antrean
operasi idempoten, server Supabase sebagai sumber kebenaran bersama.

## Rencana detail v2 (9 Des 2026, menunggu audit independen)

Strategi: parallel run (sistem keuangan berisiko tinggi) — versi Firestore
tetap hidup sebagai rilis unduhan, versi Supabase dibangun di cabang
terpisah, keluaran keduanya dibandingkan pada data yang sama sebelum cutover.
Lapisan visual tidak berubah; yang diganti lapisan perilaku data, jadi
verifikasi paritas perilaku wajib, bukan hanya tampilan.

### Fase 0 — Pembekuan Firestore
- Tag `v2.3.0-firestore`, build produksi, zip `dist`, GitHub Release dengan
  aset + checksum SHA-256 + catatan cara menjalankan dan batasnya.
- Verifikasi aset bisa dijalankan dari unduhan bersih.

### Fase 1 — Skema dan keamanan Supabase
- Migrasi SQL berversi di repo (`supabase/migrations/`), diterapkan berurutan,
  tidak ada perubahan skema manual di dashboard.
- Tabel sesuai rancangan di atas; uang `bigint`, tanggal `date`, jam `time`,
  kendala jenis/jumlah/pindah saldo/potongan sebagai check constraint.
- Indeks B-tree: `(user_id, tanggal desc, jam desc)` transaksi,
  `(user_id, deleted_at)` semua tabel, foreign key terindeks.
- RLS semua tabel, policy per operasi untuk `authenticated` dengan
  `(select auth.uid()) = user_id`, `anon` tanpa akses.
- Fungsi RPC atomik: `bayar_utang` (transaksi + pembayaran + sisa dalam satu
  transaksi database, idempoten per UUID pembayaran), `terapkan_op`
  (outbox: cek `sync_ops`, cek version, terapkan, catat).
- Tes RLS dua pengguna + anon lewat API langsung, di CI.

### Fase 2 — Lapisan data dan outbox
- Antarmuka `src/lib/db.js` dipertahankan; implementasi Supabase di belakang
  flag, Firestore tetap bisa dipilih selama parallel run.
- Penyimpanan lokal per baris di IndexedDB (Dexie): tabel baris, antrean op,
  meta kursor/konflik. Dilarang menyalin seluruh state per mutasi
  (terbukti lambat pada uji 10.000 transaksi prototipe).
- Prototipe `supabase-outbox-prototype` (5 skenario + beban 10.000) menjadi
  dasar; integrasi diuji ulang dengan IndexedDB dan Supabase sungguhan.
- Konflik field keuangan dimunculkan lewat pop-up Periksa Data; tidak ada
  last-write-wins diam-diam, tidak ada hapus otomatis.

### Fase 3 — Auth dan impor data
- Supabase Auth Google + email; profil dibuat saat login pertama.
- Impor backup JSON Firestore: pemetaan ID deterministik UUIDv5, urutan
  akun → kategori → utang → transaksi → pembayaran → budget.
- Verifikasi angka sesudah impor vs backup; selisih apa pun menghentikan
  cutover untuk pengguna itu.
- Ekspor backup dari versi Supabase memakai format JSON yang sama.

### Fase 4 — Mobile, PC, dan banyak pengguna
- PWA tetap basis; bungkus Capacitor untuk Android/iOS dan Tauri untuk PC
  memakai kode dan outbox yang sama, database lokal per perangkat.
- Sinkron antar perangkat lewat Supabase; token sesi disimpan aman per
  platform, kunci service role tidak pernah di klien.
- Privasi: kebijakan privasi, hapus akun menghapus semua baris pengguna,
  ekspor data pribadi, retensi log mutasi dibatasi.
- Beban: simulasi 1.000 pengguna, catat latensi, ukuran database, dan
  perkiraan biaya; tier gratis hanya untuk pengembangan.

### Fase 5 — Cutover dan rollback
- Cutover per pengguna lewat impor backup, bukan migrasi massal diam-diam.
- Rollback: versi Firestore tetap tersedia sebagai Release; data Supabase
  bisa diekspor kembali ke format backup JSON.
- Kriteria cutover: matriks tes lulus, audit independen tanpa temuan kritis
  terbuka, paritas perilaku terverifikasi pada data Boss dan data simulasi.

## Hasil audit independen Fable (9 Des 2026) dan koreksi rencana

Audit read-only dari repo main 2.3.0. Temuan terverifikasi ulang di kode:
listener realtime Statistik (cap 1000), Budget bulanan, Utang + seluruh
pembayaranUtang tanpa limit, RightPanel membuka dua instance useTransaksi,
db.js 1845 baris, idempotensi hanya satu perangkat, fallback batch
increment tidak idempotent.

Sepakat: listener analitik sumber kuota terbesar; agregat bulanan dan
cache-first perbaikan tercepat; rekonsiliasi saldo/sisa utang wajib;
operation ledger/outbox untuk idempotensi lintas perangkat; restore
multi-batch belum atomic; fallback database (default) berbahaya;
test rules emulator belum terbukti hijau.

Beda konteks: rekomendasi audit "jangan ganti Firestore" berlaku untuk
1 pengguna. Tujuan produk adalah pemakaian massal, jadi jalur Supabase
tetap; temuan audit masuk sebagai syarat: agregat bulanan dan rekonsiliasi
dibangun di skema Postgres sejak awal, outbox operation ledger adalah
protokol sync resmi, restore/impor memakai sesi staging, build gagal keras
bila konfigurasi database kosong.

Mode dua backend: MyDuit Cloud (Supabase bersama, pengguna tinggal login)
untuk umum; MyDuit Sendiri (Firestore milik pengguna, kuota dan data
sendiri) sebagai mode lanjutan pengguna teknis dari rilis GitHub.

## Audit rencana migrasi (9 Des 2026) — verdikt dan koreksi wajib

Verdikt audit independen: arsitektur matang, belum layak cutover.
Layak mulai Fase 0-1 sebagai spike terverifikasi. Terverifikasi di repo:
belum ada supabase/migrations atau SQL, prototipe server masih simulasi,
navigator.storage.persist belum ada.

Lima koreksi wajib sebelum pengguna dicutover:
1. RLS + RPC nyata di Postgres sungguhan: migrasi SQL berversi, RLS
   enable+force, RPC security definer memfilter auth.uid() sendiri,
   idempoten per UUID (insert on conflict do nothing), konflik version
   atomik (update where version = base_version). Skenario prototipe
   diport ke integration test Postgres.
2. CI keamanan hijau: test rules/RLS + tes negatif service_role/definer
   (pengguna A memakai UUID B harus ditolak), bukan dilewati.
3. Konflik multi-baris: bayar utang satu op outbox ke satu RPC atomik;
   dua perangkat bayar cicilan sama offline = satu sukses, satu konflik utuh.
4. Impor deterministik: UUIDv5 namespace tetap per tipe, re-impor nol
   duplikat, verifikasi sisa per utang dan saldo per akun, tautan heuristik
   ditandai perlu ditinjau.
5. Biaya dan durability: baseline Pro $25/bulan sejak go-public (Free
   pause 1 minggu, tidak untuk produksi), model egress/MAU 1.000 pengguna,
   storage.persist + uji antrean IndexedDB bertahan, SQLite native di
   Capacitor/Tauri.

Catatan lain: spike PowerSync/Electric 2-3 hari sebelum outbox produksi;
closed testing Play Store 12 penguji x 14 hari dimulai paralel;
mode Firestore Sendiri best-effort agar tidak menggandakan matriks tes.
Estimasi audit: 8-13 minggu paruh waktu sebelum cutover aman pertama.
