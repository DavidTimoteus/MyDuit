# MyDuit

[English](README.en.md) · [Aplikasi](https://myduit001.web.app) ·
[Kebijakan privasi](https://myduit001.web.app/privacy.html) ·
[Ketentuan layanan](https://myduit001.web.app/terms.html)

MyDuit adalah aplikasi web progresif (PWA) untuk mencatat keuangan pribadi.
Aplikasi ini dapat digunakan tanpa koneksi internet, lalu menyinkronkan data
ketika koneksi tersedia kembali.

## Status

Versi produksi menggunakan Supabase Auth dan PostgreSQL dengan Row Level
Security (RLS). Firebase Hosting hanya menyajikan berkas aplikasi. Versi
Firestore dipertahankan sebagai varian pengujian dan rilis unduhan pribadi.

Aplikasi belum dibuka untuk publik secara massal. Layar persetujuan Google
masih berada dalam mode pengujian, sehingga hanya pengguna uji terdaftar yang
dapat masuk. Uji konflik dua perangkat nyata dan uji RLS dengan dua JWT
pengguna nyata juga belum selesai.

## Fitur

- Pencatatan pemasukan, pengeluaran, dan pindah saldo antarrekening.
- Catat Cepat satu baris di tab Transaksi: ketik `kopi 15rb gopay` dan
  parser lokal (tanpa AI, jalan luring) mengisi pratinjau jenis, nominal,
  rekening, kategori, keterangan, dan tanggal untuk ditinjau/dikoreksi
  sebelum simpan — tidak ada simpan otomatis, dan yang ragu (dua nominal,
  rekening tidak disebut) dikosongkan dengan peringatan. Kategori yang
  ditulis eksplisit menang atas tebakan kata kunci (mis. `bakpao dompet
  jajan 5000` masuk kategori Jajan bila ada); bila kategori persis itu
  tidak ada, kamus sinonim Indonesia+Inggris mencari kategori pengguna
  yang paling mendekati, dan yang sama dekatnya dikosongkan. Teks dari
  aplikasi lain bisa dibagikan ke MyDuit (share-target) dan mendarat di
  kolom yang sama untuk ditinjau. Sesudah tersimpan, sisa anggaran
  kategori itu bulan ini langsung dibalas bila anggarannya ada, dan toast
  menyediakan tombol Urungkan. Teks yang sering dipakai bisa disimpan
  jadi favorit (maks 12) dan muncul sebagai chip sekali ketuk yang hanya
  mengisi kolom + pratinjau untuk ditinjau — tidak pernah menyimpan
  sendiri. Favorit tersimpan lokal di perangkat per pengguna
  (localStorage), tidak masuk sinkronisasi/server, tidak ikut pindah
  antar perangkat, dan terhapus saat keluar akun.
- Pesan kepercayaan eksplisit di layar masuk dan menu Cadangan Data:
  gratis tanpa batas jumlah rekening, tanpa login bank (pencatatan
  manual), data bisa diekspor/dicadangkan JSON, data tidak dijual, dan
  hapus data/akun tersedia — sesuai fitur dan kebijakan privasi yang
  berlaku. Di modal edit rekening, memasukkan saldo nyata menampilkan
  selisih rekonsiliasi terhadap saldo tercatat tanpa mengubah data;
  koreksi hanya diterapkan lewat tombol Simpan (jalur koreksi saldo
  yang sudah ada).
- Rekening, kategori, anggaran bulanan, utang, cicilan, dan piutang, dengan
  opsi menyembunyikan yang sudah lunas dari daftar utama.
- Impor mutasi bank CSV generik di menu Cadangan Data (PDF mutasi tidak
  didukung): berkas dibaca lokal di perangkat dan tidak diunggah ke mana
  pun. Pemisah (`;`/`,`/tab), kop/footer bank, pemetaan kolom tanggal,
  keterangan, dan debit/kredit atau nominal bertanda/DB-CR ditinjau di
  pratinjau sebelum impor; nominal format Indonesia dan internasional
  serta tanggal Indonesia dan ISO dikenali. Baris gagal dibaca dan
  duplikat (terhadap transaksi yang sudah ada maupun di dalam berkas)
  ditandai dan default tidak ikut; baris pindah saldo antar-rekening
  sendiri bisa ditandai untuk dilewati. Kategori dipilih manual di
  pratinjau atau dari aturan kata kunci yang tersimpan lokal di perangkat.
  Saldo sebelum/sesudah ditampilkan, impor yang membuat saldo akhir minus
  diblokir (koreksi saldo awal dulu), dan transaksi masuk lewat jalur
  simpan/outbox/sinkronisasi yang sama seperti catat manual. Batas 2 MB
  dan 500 baris per impor.
- Pembayaran utang dan penerimaan piutang, termasuk pembayaran sebagian,
  pelunasan, dan potongan cicilan. Piutang baru wajib memilih sumber dana:
  saldo rekening itu dipotong tepat sekali lewat transaksi pengeluaran
  kategori Piutang (hanya rekening bersaldo cukup yang bisa dipilih), dan
  mengedit piutang lama tidak memotong saldo lagi. Form piutang menyediakan
  tanggal diberikan (default hari ini, boleh tanggal lampau, tidak boleh
  masa depan): transaksi pengeluaran "Beri piutang" tercatat pada tanggal
  itu, daftar piutang menampilkan tanggal + umurnya, dan koreksi tanggal
  di edit menggeser transaksi beri yang cocok unik tanpa memotong saldo
  lagi. Jatuh tempo utang/piutang
  non-cicilan bersifat opsional (default kosong, tampil "Tanpa jatuh tempo"
  dan tidak ditandai terlambat).
- Panel Sisa Aman Belanja di layar Rekening: satu angka aman belanja
  bulan ini (total saldo dikurangi kewajiban utang/cicilan yang jatuh
  tempo sampai akhir bulan ini dan sisa anggaran bulan ini yang belum
  terpakai termasuk rollover dari bulan lalu; piutang tidak dihitung
  sebagai uang), jatah aman harian
  (dibagi sisa hari bulan ini termasuk hari ini, dibulatkan ke bawah),
  rincian komponen yang bisa dibuka untuk audit, perkiraan kewajiban
  bulan depan dari jadwal yang ada, dan strip tagihan/cicilan terdekat
  (piutang tampil terpisah). Anggaran kategori utang/cicilan tidak
  dikurangi dua kali.
- Anggaran zero-based + rollover di sub-tab Anggaran, diturunkan dari data
  yang sudah ada tanpa format/migrasi baru: "Belum dialokasikan bulan ini"
  = pemasukan tercatat bulan ini dikurangi total batas anggaran bulan ini
  (rollover tidak dihitung di sini karena sudah dialokasikan bulan lalu;
  bila pemasukan belum tercatat hasilnya bisa minus dan tidak pernah
  dikarang dari saldo). Sisa tersedia tiap kategori di akhir bulan lalu
  (batas + rollover − terpakai) bergeser ke bulan ini, berantai selama
  anggarannya ada tiap bulan (maks 12 bulan); kelebihan belanja bulan lalu
  ikut mengurangi jatah bulan ini, dan jeda sebulan tanpa anggaran berarti
  mulai bersih. Kartu kategori menampilkan tersedia bertanda minus bila
  lewat, dan sisa aman belanja mencadangkan tersedia yang sama termasuk
  rollover agar tidak dobel hitung.
- Indikator status sinkronisasi yang terlihat (sidebar desktop dan di atas
  konten mobile): tersinkron, menyinkronkan, menunggu N perubahan, luring,
  gagal dengan tombol coba lagi, atau konflik yang perlu ditinjau — diketuk
  untuk detail jumlah menunggu/konflik dan waktu terakhir tersinkron.
  Keadaan diturunkan dari antrean outbox nyata, jadi tidak pernah mengklaim
  tersinkron selagi ada perubahan tertahan.
- Statistik, laporan PDF, serta ekspor dan impor cadangan JSON.
- Pemeriksaan data untuk duplikat, transaksi tanpa kategori, dan konflik
  sinkronisasi yang harus diputuskan pengguna.
- Halaman khusus konflik sinkronisasi: penjelasan ringkas per konflik
  (termasuk alasan persis dari server) dan pilihan pakai versi saya atau
  versi server; tidak ada penghapusan otomatis. "Pakai versi saya"
  mengirim ulang di atas versi server terbaru dan memberi tahu bila
  perubahan bentrok lagi, bukan diam.
- Sinkronisasi luring ke daring mengirim antrean operasi secara batch
  (maksimal 100 operasi per permintaan) bila server mendukung.
- Sinkronisasi jalan saat aplikasi dibuka, kembali fokus/terlihat,
  berkala selagi terlihat, kembali daring, dan langsung sesudah mencatat
  (operasi naik satu batch sesudah jeda pendek) — perubahan dari perangkat
  lain tidak menunggu muat ulang. Jeda acak lebar (0–5 detik bila ada
  operasi tertunda, 5–30 detik bila tidak) hanya untuk kembali daring,
  satu-satunya pemicu yang bisa serentak massal; membuka aplikasi nyaris
  langsung. Tarikan data bersifat delta berkursor per tabel dan kegagalan
  sementara di-backoff.
- Urutan kartu rekening dapat diatur pengguna (seret kartu di web, seret
  pegangan di mobile), tersimpan di perangkat dan berlaku di pilihan rekening.
- Pindai struk dengan Tesseract.js di perangkat atau Gemini API dengan kunci
  milik pengguna sendiri. Mesin OCR lokal disiapkan saat form dibuka selagi
  daring (indikator "Siap offline"), lalu pindai berikutnya berjalan luring;
  progress jujur per tahap dan pembacaan yang macet dihentikan dengan pesan.
  Merchant/keterangan hasil pindai melewati gerbang anti huruf liar
  (kamus, struktur kata, voting kandidat): teks yang tidak terbaca yakin
  dikosongkan dengan peringatan, bukan diisi garble ke form.
  Hasil pindai juga divalidasi matematikanya: jumlah item ber-harga
  ditambah pajak/layanan lalu dikurangi diskon/voucher dicocokkan ke total
  tercetak (toleransi pembulatan Rp100). Cocok berarti diam; selisih
  menyorot nominal dan keterangan dengan pesan berisi selisihnya, dan item
  yang belum menjumlah ke total ditandai sebagai kemungkinan item tidak
  terbaca — nominal tidak pernah diubah diam-diam dan simpan tidak
  diblokir.
- Kunci aplikasi lokal pilihan PIN 6 digit atau pola 3×3 smooth (minimal 4 titik, garis mengikuti jari),
  tersimpan sebagai hash PBKDF2 tersalt dengan masa tunggu sesudah 5 kali salah.
- Antarmuka Bahasa Indonesia dan Bahasa Inggris.
- Mata uang pencatatan tetap, dengan tampilan konversi berdasarkan kurs
  historis transaksi. Kurs terkini intraday dari Coinbase (tanpa kunci API,
  cache 5 menit), cadangan harian open.er-api/currency-api/Frankfurter, dan
  cadangan luring; label menampilkan sumber serta waktu ambil/publikasi.
- Font ikon Material Symbols subset yang disimpan lokal dan dimuat melalui
  precache, sehingga ikon tetap tampil tanpa CDN.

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

## Pengembangan lokal

Prasyarat: Node.js 20 atau lebih baru dan npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Isi `.env.local` sesuai backend yang digunakan. Untuk Supabase, tetapkan
`VITE_BACKEND=supabase`, `VITE_SUPABASE_URL`, dan
`VITE_SUPABASE_ANON_KEY`. Untuk Firestore, isi konfigurasi Firebase dan
`VITE_FIREBASE_DATABASE_ID` apabila basis data yang digunakan bukan
`(default)`.

Perintah utama:

```bash
npm run check          # Pengujian, lint, dan build
npm run build          # Build ke dist/
npm run test:platform  # Pemeriksaan Supabase produksi tanpa menulis data
npm run deploy:cutover # Pemeriksaan dan deploy produksi Supabase
```

`npm run deploy:hosting` membangun varian Firestore dan bukan perintah deploy
produksi Supabase.

## Dokumentasi

- [Status dan rancangan migrasi Supabase](docs/MIGRASI-SUPABASE.md)
- [Panduan kontribusi](CONTRIBUTING.md)
- [Font ikon lokal](public/fonts/README.md)

## Lisensi

Proyek ini dilisensikan di bawah [Lisensi MIT](LICENSE).
