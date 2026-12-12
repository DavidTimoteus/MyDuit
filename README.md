# MyDuit

[English](README.en.md) · [Aplikasi](https://myduit001.web.app) ·
[Kebijakan privasi](https://myduit001.web.app/privacy.html) ·
[Ketentuan layanan](https://myduit001.web.app/terms.html)

MyDuit adalah aplikasi web progresif (PWA) untuk mencatat keuangan pribadi:
pemasukan, pengeluaran, pindah saldo, anggaran, utang/cicilan/piutang, dan
analisis deskriptif dari data yang tercatat. Aplikasi dapat digunakan tanpa
koneksi internet, lalu menyinkronkan data ketika koneksi tersedia kembali.

- **Pencatatan manual** — tanpa login bank, tanpa batas jumlah rekening.
- **Luring dulu** — data tersimpan di perangkat dan naik lewat antrean
  sinkronisasi (outbox) saat daring.
- **Analisis yang bisa diaudit** — tiap angka punya rumus, komponen, sumber
  patokan, dan periode data yang bisa dibuka. Edukasi, bukan nasihat
  keuangan personal, tanpa skor karangan dan tanpa rekomendasi produk.

## Daftar isi

- [Status](#status)
- [Cara pakai](#cara-pakai)
- [Fitur](#fitur)
- [Analisis keuangan: definisi dan patokan](#analisis-keuangan-definisi-dan-patokan)
- [Keamanan dan privasi](#keamanan-dan-privasi)
- [Teknologi](#teknologi)
- [Struktur proyek](#struktur-proyek)
- [Pengembangan, pengujian, dan deploy](#pengembangan-pengujian-dan-deploy)
- [Rollback](#rollback)
- [Batasan jujur](#batasan-jujur)
- [Dokumentasi](#dokumentasi)
- [Lisensi](#lisensi)

## Status

| Hal | Keadaan |
| --- | --- |
| Backend produksi | Supabase Auth dan PostgreSQL dengan Row Level Security (RLS) |
| Hosting | Firebase Hosting hanya menyajikan berkas aplikasi |
| Varian Firestore | Dipertahankan sebagai varian pengujian dan rilis unduhan pribadi |
| Ketersediaan | Belum dibuka untuk publik secara massal |
| Belum selesai | Uji konflik dua perangkat nyata dan uji RLS dengan dua JWT pengguna nyata |

## Cara pakai

1. Buka [aplikasi](https://myduit001.web.app) dan masuk dengan akun Google.
2. Tambahkan rekening dan kategori, atau pakai kategori bawaan.
3. Catat transaksi manual, lewat Catat Cepat satu baris, pindai struk, atau
   impor mutasi CSV.
4. Atur anggaran bulanan, lalu pantau Sisa Aman Belanja di layar Rekening.
5. Catat utang, cicilan, dan piutang beserta pembayaran/penerimaannya.
6. Buka tab Statistik untuk empat kartu analisis; ketuk **Rumus & komponen**
   di tiap kartu untuk melihat definisi dan komponen angkanya.
7. Cadangkan data sebagai JSON dari menu Cadangan Data kapan pun.

## Fitur

### Pencatatan

- Pemasukan, pengeluaran, dan pindah saldo antarrekening.
- **Catat Cepat** satu baris di tab Transaksi: ketik `kopi 15rb gopay` dan
  parser lokal (tanpa AI, jalan luring) mengisi pratinjau jenis, nominal,
  rekening, kategori, keterangan, dan tanggal untuk ditinjau/dikoreksi
  sebelum simpan — tidak ada simpan otomatis, dan yang ragu (dua nominal,
  rekening tidak disebut) dikosongkan dengan peringatan.
  - Kategori yang ditulis eksplisit menang atas tebakan kata kunci (mis.
    `bakpao dompet jajan 5000` masuk kategori Jajan bila ada); bila kategori
    persis itu tidak ada, kamus sinonim Indonesia+Inggris mencari kategori
    pengguna yang paling mendekati, dan yang sama dekatnya dikosongkan.
  - Teks dari aplikasi lain bisa dibagikan ke MyDuit (share-target) dan
    mendarat di kolom yang sama untuk ditinjau.
  - Sesudah tersimpan, sisa anggaran kategori itu bulan ini langsung dibalas
    bila anggarannya ada, dan toast menyediakan tombol Urungkan.
  - Teks yang sering dipakai bisa disimpan jadi favorit (maks 12) dan muncul
    sebagai chip sekali ketuk yang hanya mengisi kolom + pratinjau untuk
    ditinjau — tidak pernah menyimpan sendiri. Favorit tersimpan lokal di
    perangkat per pengguna (localStorage), tidak masuk sinkronisasi/server,
    tidak ikut pindah antar perangkat, dan terhapus saat keluar akun.
- **Pindai struk** dengan Tesseract.js di perangkat atau Gemini API dengan
  kunci milik pengguna sendiri.
  - Mesin OCR lokal disiapkan saat form dibuka selagi daring (indikator
    "Siap offline"), lalu pindai berikutnya berjalan luring; progress jujur
    per tahap dan pembacaan yang macet dihentikan dengan pesan.
  - Merchant/keterangan hasil pindai melewati gerbang anti huruf liar
    (kamus, struktur kata, voting kandidat): teks yang tidak terbaca yakin
    dikosongkan dengan peringatan, bukan diisi garble ke form.
  - Hasil pindai divalidasi matematikanya: jumlah item ber-harga ditambah
    pajak/layanan lalu dikurangi diskon/voucher dicocokkan ke total tercetak
    (toleransi pembulatan Rp100). Cocok berarti diam; selisih menyorot
    nominal dan keterangan dengan pesan berisi selisihnya, dan item yang
    belum menjumlah ke total ditandai sebagai kemungkinan item tidak
    terbaca — nominal tidak pernah diubah diam-diam dan simpan tidak
    diblokir.
- **Impor mutasi bank CSV generik** di menu Cadangan Data (PDF mutasi tidak
  didukung): berkas dibaca lokal di perangkat dan tidak diunggah ke mana pun.
  - Pemisah (`;`/`,`/tab), kop/footer bank, pemetaan kolom tanggal,
    keterangan, dan debit/kredit atau nominal bertanda/DB-CR ditinjau di
    pratinjau sebelum impor; nominal format Indonesia dan internasional
    serta tanggal Indonesia dan ISO dikenali.
  - Baris gagal dibaca dan duplikat (terhadap transaksi yang sudah ada
    maupun di dalam berkas) ditandai dan default tidak ikut; baris pindah
    saldo antar-rekening sendiri bisa ditandai untuk dilewati.
  - Kategori dipilih manual di pratinjau atau dari aturan kata kunci yang
    tersimpan lokal di perangkat. Saldo sebelum/sesudah ditampilkan, impor
    yang membuat saldo akhir minus diblokir (koreksi saldo awal dulu), dan
    transaksi masuk lewat jalur simpan/outbox/sinkronisasi yang sama seperti
    catat manual. Batas 2 MB dan 500 baris per impor.

### Rekening, anggaran, dan sisa aman

- Rekening, kategori, dan anggaran bulanan. Urutan kartu rekening dapat
  diatur pengguna (seret kartu di web, seret pegangan di mobile), tersimpan
  di perangkat dan berlaku di pilihan rekening.
- Di modal edit rekening, memasukkan saldo nyata menampilkan selisih
  rekonsiliasi terhadap saldo tercatat tanpa mengubah data; koreksi hanya
  diterapkan lewat tombol Simpan (jalur koreksi saldo yang sudah ada).
- **Anggaran zero-based + rollover** di sub-tab Anggaran, diturunkan dari
  data yang sudah ada tanpa format/migrasi baru:
  - "Belum dialokasikan bulan ini" = pemasukan tercatat bulan ini dikurangi
    total batas anggaran bulan ini (rollover tidak dihitung di sini karena
    sudah dialokasikan bulan lalu; bila pemasukan belum tercatat hasilnya
    bisa minus dan tidak pernah dikarang dari saldo).
  - Sisa tersedia tiap kategori di akhir bulan lalu (batas + rollover −
    terpakai) bergeser ke bulan ini, berantai selama anggarannya ada tiap
    bulan (maks 12 bulan); kelebihan belanja bulan lalu ikut mengurangi
    jatah bulan ini, dan jeda sebulan tanpa anggaran berarti mulai bersih.
  - Kartu kategori menampilkan tersedia bertanda minus bila lewat.
- **Panel Sisa Aman Belanja** di layar Rekening: satu angka aman belanja
  bulan ini, jatah harian tambahan di luar anggaran, rincian komponen yang
  bisa dibuka untuk audit, perkiraan kewajiban bulan depan dari jadwal yang
  ada, dan strip tagihan/cicilan terdekat (piutang tampil terpisah).
  Definisinya ada di
  [Analisis keuangan](#analisis-keuangan-definisi-dan-patokan).

### Utang, cicilan, dan piutang

- Utang, cicilan, dan piutang, dengan opsi menyembunyikan yang sudah lunas
  dari daftar utama.
- Pembayaran utang dan penerimaan piutang, termasuk pembayaran sebagian,
  pelunasan, dan potongan cicilan.
- Piutang baru wajib memilih sumber dana: saldo rekening itu dipotong tepat
  sekali lewat transaksi pengeluaran kategori Piutang (hanya rekening
  bersaldo cukup yang bisa dipilih), dan mengedit piutang lama tidak
  memotong saldo lagi.
- Form piutang menyediakan tanggal diberikan (default hari ini, boleh
  tanggal lampau, tidak boleh masa depan): transaksi pengeluaran "Beri
  piutang" tercatat pada tanggal itu, daftar piutang menampilkan tanggal +
  umurnya, dan koreksi tanggal di edit menggeser transaksi beri yang cocok
  unik tanpa memotong saldo lagi.
- Jatuh tempo utang/piutang non-cicilan bersifat opsional (default kosong,
  tampil "Tanpa jatuh tempo" dan tidak ditandai terlambat).

### Sinkronisasi dan data

- **Indikator status sinkronisasi** yang terlihat (sidebar desktop dan di
  atas konten mobile): tersinkron, menyinkronkan, menunggu N perubahan,
  luring, gagal dengan tombol coba lagi, atau konflik yang perlu ditinjau —
  diketuk untuk detail jumlah menunggu/konflik dan waktu terakhir
  tersinkron. Keadaan diturunkan dari antrean outbox nyata, jadi tidak
  pernah mengklaim tersinkron selagi ada perubahan tertahan.
- Sinkronisasi luring ke daring mengirim antrean operasi secara batch
  (maksimal 100 operasi per permintaan) bila server mendukung.
- Sinkronisasi jalan saat aplikasi dibuka, kembali fokus/terlihat, berkala
  selagi terlihat, kembali daring, dan langsung sesudah mencatat (operasi
  naik satu batch sesudah jeda pendek) — perubahan dari perangkat lain tidak
  menunggu muat ulang. Jeda acak lebar (0–5 detik bila ada operasi tertunda,
  5–30 detik bila tidak) hanya untuk kembali daring, satu-satunya pemicu
  yang bisa serentak massal; membuka aplikasi nyaris langsung. Tarikan data
  bersifat delta berkursor per tabel dan kegagalan sementara di-backoff.
- **Pemeriksaan data** untuk duplikat, transaksi tanpa kategori, dan konflik
  sinkronisasi yang harus diputuskan pengguna.
- **Halaman khusus konflik sinkronisasi**: penjelasan ringkas per konflik
  (termasuk alasan persis dari server) dan pilihan pakai versi saya atau
  versi server; tidak ada penghapusan otomatis. "Pakai versi saya" mengirim
  ulang di atas versi server terbaru dan memberi tahu bila perubahan bentrok
  lagi, bukan diam.
- Laporan PDF, serta ekspor dan impor cadangan JSON.

### Antarmuka dan mata uang

- Antarmuka Bahasa Indonesia dan Bahasa Inggris.
- Mata uang pencatatan tetap, dengan tampilan konversi berdasarkan kurs
  historis transaksi. Kurs terkini intraday dari Coinbase (tanpa kunci API,
  cache 5 menit), cadangan harian open.er-api/currency-api/Frankfurter, dan
  cadangan luring; label menampilkan sumber serta waktu ambil/publikasi.
- Font ikon Material Symbols subset yang disimpan lokal dan dimuat melalui
  precache, sehingga ikon tetap tampil tanpa CDN.
- Pesan kepercayaan eksplisit di layar masuk dan menu Cadangan Data: gratis
  tanpa batas jumlah rekening, tanpa login bank (pencatatan manual), data
  bisa diekspor/dicadangkan JSON, data tidak dijual, dan hapus data/akun
  tersedia — sesuai fitur dan kebijakan privasi yang berlaku.

## Analisis keuangan: definisi dan patokan

Tab Statistik menampilkan empat kelompok kartu — **Posisi**, **Arus Kas**,
**Ketahanan**, **Beban Utang** — plus insight deskriptif periode terpilih.
Semua angka dihitung dari data tercatat pengguna sendiri; cakupan data
(tanggal mulai–akhir dan jumlah transaksi) ditampilkan di panel. Ini edukasi,
bukan nasihat keuangan personal: tidak ada vonis sehat/boros, skor resmi,
atau rekomendasi produk/investasi.

### Tiga kelas arus

| Kelas | Isi | Perlakuan |
| --- | --- | --- |
| Konsumsi | Pengeluaran hidup sehari-hari | Masuk savings rate |
| Neraca | Pokok utang, beri/terima piutang, pinjaman masuk, transfer antar-rekening sendiri | Di luar savings rate; mengubah saldo dan utang/piutang berlawanan arah |
| Biaya keuangan | Bunga/admin/denda yang terdeteksi dari kategori atau catatan | Masuk savings rate |

Batas deteksi biaya keuangan: bunga yang menyatu di dalam cicilan tanpa
catatan terpisah tidak bisa dipisahkan dari data yang ada, jadi pembayaran
cicilan tercatat masuk neraca apa adanya.

### Definisi tiap angka

| Angka | Definisi persis | Patokan/sumber |
| --- | --- | --- |
| Kekayaan bersih | Saldo semua rekening aktif + sisa piutang − sisa utang/cicilan. Aset di luar rekening dan utang tak tercatat tidak masuk | — |
| Tren posisi 6 bulan | Perkiraan: bulan lalu ditarik mundur dari posisi sekarang memakai perubahan arus sejati tiap bulan (pemasukan sejati − konsumsi − biaya keuangan) | — |
| Savings rate | (Pemasukan tercatat sejati − konsumsi − biaya keuangan) / pemasukan tercatat sejati, tren 3/6/12 bulan. Disebut "pemasukan tercatat" karena data tidak tahu penghasilan kotor/bersih | Tanpa vonis; angka dan tren saja |
| Baseline penghasilan | Persentil 25 pemasukan sejati 6 bulan penuh terakhir, bukan rata-rata, supaya bulan sepi tetap tertutup | Praktik penghasilan tidak tetap |
| Kewajiban pasti | Cicilan/utang terjadwal jatuh tempo bulan ini dan bulan depan dari jadwal yang ada; pemasukan masa depan tidak dihitung | Jadwal tercatat pengguna |
| Dana darurat | Saldo rekening tercatat saja / rata-rata pengeluaran wajib per bulan (3 bulan penuh terakhir). Kategori wajib bisa diubah pengguna; penanda tersimpan lokal di perangkat per pengguna, default dari nama kategori bawaan (makanan, transportasi, tagihan, kesehatan, pendidikan, dst.) | Rentang edukasi OJK: 3–6x pengeluaran bulanan untuk lajang, 6–12x bila ada tanggungan |
| Rasio cicilan | Total cicilan per bulan tercatat / rata-rata pemasukan tercatat sejati 3 bulan penuh terakhir. Utang tanpa cicilan per bulan tidak masuk rasio dan dilaporkan terpisah. Cicilan konsumtif dipisah bila terdeteksi dari nama/deskripsi | Edukasi OJK: cicilan total maksimal 30% penghasilan bulanan — batas atas, bukan target/zona aman |
| Tagihan tepat waktu | Pembayaran tercatat pada/sebelum hari jatuh tempo, dari riwayat pembayaran 6 bulan terakhir | Data tercatat pengguna |
| Hari tanpa utang baru | Hari sejak utang baru terakhir tercatat; tidak dihitung bila tanggalnya tidak tercatat | Data tercatat pengguna |
| Rata-rata harian | Pengeluaran periode dibagi hari yang sudah berlalu (bulan berjalan tidak dibagi sebulan penuh), dengan tanda cakupan s.d. tanggal | — |
| Sisa aman belanja | Total saldo − kewajiban jatuh tempo s.d. akhir bulan ini − cadangan anggaran belum terpakai di luar kewajiban itu (termasuk rollover); piutang tidak dihitung sebagai uang. Jatah harian = sisa aman / sisa hari termasuk hari ini, dibulatkan ke bawah, dan merupakan tambahan di luar anggaran menurut definisi ini | — |

Anti dobel sisa aman: anggaran manual seperti "Tagihan" bisa berisi cicilan
yang sama dengan kewajiban terjadwal, dan isinya tidak bisa dibedakan dari
data. Karena itu cadangan anggaran yang dikurangi adalah sisa anggaran total
dikurangi tumpang tindih maksimum sebesar kewajiban bulan ini — kewajiban
yang sama tidak pernah dikurangi dua kali. Bila anggaran itu sebenarnya
bukan untuk kewajiban tersebut, cadangan yang dikurangi bisa lebih kecil
dari sisa anggaran penuh (maks sebesar kewajiban); komponen tumpang tindih
ditampilkan di rincian panel agar bisa diaudit.

## Keamanan dan privasi

- **Backend produksi**: Supabase Auth (Google) dan PostgreSQL dengan Row
  Level Security per pengguna; Firebase Hosting hanya menyajikan berkas
  aplikasi. Rincian ada di [kebijakan privasi](https://myduit001.web.app/privacy.html)
  dan [ketentuan layanan](https://myduit001.web.app/terms.html).
- **Tanpa login bank**: pencatatan manual; impor CSV dibaca lokal di
  perangkat dan tidak diunggah.
- **Data bisa dibawa pergi**: ekspor/cadangan JSON dan hapus data/akun
  tersedia. Data tidak dijual.
- **Kunci aplikasi lokal**: PIN 6 digit atau pola 3×3 smooth (minimal 4
  titik, garis mengikuti jari), tersimpan sebagai hash PBKDF2 tersalt dengan
  masa tunggu sesudah 5 kali salah.
- **Penyimpanan lokal per perangkat** (tidak ikut sinkron): favorit Catat
  Cepat, penanda kategori wajib, urutan kartu rekening, dan aturan kata
  kunci impor CSV. Kunci Gemini OCR adalah milik pengguna sendiri dan
  disimpan di perangkat.
- **Konflik sinkronisasi** tidak pernah dihapus otomatis; pengguna memilih
  versi saya atau versi server.

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Antarmuka | React 19, Vite 6, Tailwind CSS v4 |
| PWA | vite-plugin-pwa dan Workbox |
| Backend produksi | Supabase Auth, PostgreSQL, RLS, RPC |
| Penyimpanan lokal | IndexedDB dan antrean operasi keluar (outbox) |
| Hosting | Firebase Hosting |
| OCR | Tesseract.js dan Gemini API opsional |
| Grafik dan laporan | Chart.js, jsPDF, jspdf-autotable |
| Spreadsheet | SheetJS |

## Struktur proyek

```text
desktop/       Pembungkus Electron untuk Windows
mobile/twa/    Pembungkus Android Trusted Web Activity
public/        Ikon, font lokal, halaman privasi, dan ketentuan layanan
src/           Kode aplikasi React
supabase/      Migrasi PostgreSQL, RLS, RPC, dan pengujian skema
docs/          Dokumen rancangan dan status migrasi
scripts/       Skrip bantu (gabung migrasi, generator desain)
services/      Layanan pendamping (mis. OCR Python)
.github/       Workflow CI
```

## Pengembangan, pengujian, dan deploy

Prasyarat: Node.js 20 atau lebih baru dan npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Isi `.env.local` sesuai backend yang digunakan. Untuk Supabase, tetapkan
`VITE_BACKEND=supabase`, `VITE_SUPABASE_URL`, dan `VITE_SUPABASE_ANON_KEY`.
Untuk Firestore, isi konfigurasi Firebase dan `VITE_FIREBASE_DATABASE_ID`
apabila basis data yang digunakan bukan `(default)`. Nilai rahasia tidak
pernah dicantumkan di repo.

Perintah utama:

```bash
npm run check          # Pengujian, lint, dan build
npm run build          # Build ke dist/
npm run test:platform  # Pemeriksaan Supabase produksi tanpa menulis data
npm run deploy:cutover # Pemeriksaan dan deploy produksi Supabase
```

`npm run deploy:hosting` membangun varian Firestore dan bukan perintah deploy
produksi Supabase.

Sebelum deploy, bandingkan versi live dengan build repo (fitur dan hash
bundle), pastikan `.env.local` lengkap, dan verifikasi isi bundle live
sesudah deploy: hash bundle live harus sama dengan `dist/` lokal. Bila versi
live punya fitur yang tidak ada di repo, berhenti dan laporkan — jangan
deploy menimpa.

## Rollback

Titik kembali adalah commit produksi terakhir yang terverifikasi beserta hash
bundle live-nya. Prosedur:

1. Buat worktree bersih dari commit titik kembali (jangan sentuh checkout
   kerja yang kotor).
2. Salin `.env.local` lengkap ke worktree itu; hapus salinannya sesudah
   selesai. Nilai env tidak pernah ditampilkan.
3. Build dengan `VITE_BACKEND=supabase npx vite build` dan pastikan nama
   bundle `dist/assets/index-*.js` persis sama dengan bundle live titik
   kembali. Beda hash = berhenti, jangan deploy.
4. Deploy ulang titik kembali dengan `npm run deploy:cutover`.
5. Verifikasi: root 200, bundle live kembali ke hash titik kembali, mode demo
   tanpa page error, header keamanan (CSP/HSTS) ada.
6. Hapus worktree rollback beserta salinan `.env.local` di dalamnya.

Paket analisis keuangan tidak memakai migrasi produksi: penanda kategori
wajib lokal per perangkat, jadi versi lama mengabaikannya dan rollback tidak
menyentuh data pengguna.

## Batasan jujur

- Belum dibuka untuk publik secara massal; uji konflik dua perangkat nyata
  dan RLS dua JWT pengguna nyata belum selesai.
- Analisis hanya sebaik data yang dicatat: transaksi yang tidak dicatat,
  aset di luar rekening, dan utang tak tercatat tidak terlihat oleh angka
  mana pun di aplikasi.
- Tren posisi adalah perkiraan dari arus tercatat; utang/piutang baru tanpa
  transaksi dan koreksi saldo manual tidak tertangkap.
- Biaya keuangan yang menyatu di cicilan tanpa catatan terpisah tidak bisa
  dipisahkan; deteksi konsumtif hanya dari nama/deskripsi tercatat.
- Panel analisis membaca maksimal 1.000 transaksi 12 bulan terakhir; cakupan
  nyata selalu ditampilkan, dan data yang lebih tua dari itu tidak masuk.
- Penanda kategori wajib, favorit, dan urutan rekening tersimpan per
  perangkat dan tidak ikut pindah antar perangkat.
- Angka analisis adalah edukasi dari data tercatat, bukan nasihat keuangan
  personal dan bukan skor resmi lembaga mana pun.

## Dokumentasi

- [Status dan rancangan migrasi Supabase](docs/MIGRASI-SUPABASE.md)
- [Panduan kontribusi](CONTRIBUTING.md)
- [Font ikon lokal](public/fonts/README.md)

## Lisensi

Proyek ini dilisensikan di bawah [Lisensi MIT](LICENSE).
