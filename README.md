<div align="center">

# MyDuit

**Catat keuangan pribadi dalam hitungan detik — luring dulu, tanpa login bank,
dan setiap angka analisisnya bisa diaudit.**

[Buka aplikasi](https://myduit001.web.app) ·
[English](README.en.md) ·
[Privasi](https://myduit001.web.app/privacy.html) ·
[Ketentuan](https://myduit001.web.app/terms.html)

[![CI](https://github.com/DavidTimoteus/MyDuit/actions/workflows/ci-check.yml/badge.svg)](https://github.com/DavidTimoteus/MyDuit/actions/workflows/ci-check.yml)
[![Lisensi: MIT](https://img.shields.io/badge/lisensi-MIT-green.svg)](LICENSE)

<img src="docs/assets/myduit-statistik.png" alt="Tab Statistik MyDuit mode demo: kartu Posisi, Arus Kas, Ketahanan, dan Beban Utang" width="640">

<sub>Mode demo. Angka contoh, bukan data pengguna.</sub>

</div>

| | |
| --- | --- |
| ✍️ **Catat cepat** | Satu baris `kopi 15rb gopay`, pindai struk, atau impor CSV |
| 📴 **Luring dulu** | Data tersimpan di perangkat, naik saat daring |
| 🔍 **Bisa diaudit** | Tiap angka punya rumus, komponen, sumber, dan periode |
| 🏦 **Tanpa login bank** | Pencatatan manual, rekening tanpa batas jumlah |

> [!NOTE]
> Analisis MyDuit adalah edukasi dari data tercatat — bukan nasihat keuangan
> personal, bukan skor resmi, dan tanpa rekomendasi produk/investasi.

## Daftar isi

- [Cara pakai](#cara-pakai)
- [Fitur](#fitur)
- [Analisis keuangan](#analisis-keuangan)
- [Keamanan dan privasi](#keamanan-dan-privasi)
- [Status dan batasan](#status-dan-batasan)
- [Untuk pengembang](#untuk-pengembang)
- [Lisensi](#lisensi)

## Cara pakai

1. Buka [aplikasi](https://myduit001.web.app), masuk dengan akun Google.
2. Tambahkan rekening dan kategori, atau pakai kategori bawaan.
3. Catat manual, lewat Catat Cepat, pindai struk, atau impor mutasi CSV.
4. Atur anggaran bulanan; pantau Sisa Aman Belanja di layar Rekening.
5. Catat utang, cicilan, dan piutang beserta pembayaran/penerimaannya.
6. Buka tab Statistik; ketuk **Rumus & komponen** di tiap kartu analisis.
7. Cadangkan data sebagai JSON dari menu Cadangan Data kapan pun.

## Fitur

| Kelompok | Isi |
| --- | --- |
| **Pencatatan** | Pemasukan, pengeluaran, pindah saldo; Catat Cepat satu baris; pindai struk OCR; impor mutasi CSV |
| **Rekening & anggaran** | Anggaran zero-based + rollover, Sisa Aman Belanja + jatah harian, rekonsiliasi saldo, urutan kartu bisa diatur |
| **Investasi** | Tab keempat di Rekening: beli/jual/tukar aset (emas, reksadana, saham, kripto, lainnya) harga manual + tanggal transaksi; modal pindah kantong bukan belanja, fee/untung/rugi masuk arus, nilai aset komponen Posisi terpisah dari tunai. Transaksi investasi bisa diedit/dihapus dari riwayat aset (barisnya di menu Transaksi tetap terkunci): riwayat sesudahnya dihitung ulang kronologis (modal rata-rata, modal kembali, untung/rugi, baris tunai pokok/hasil), koreksi yang membuat riwayat tidak sah ditolak; aset bisa diedit namanya/jenis/satuannya dan dihapus bila riwayatnya kosong |
| **Utang & piutang** | Cicilan, pembayaran sebagian, potongan cicilan, piutang bersumber dana + tanggal diberikan, jatuh tempo opsional |
| **Sinkronisasi** | Indikator status terlihat, antrean outbox, halaman konflik manual, pemeriksaan data |
| **Laporan & data** | Laporan PDF, ekspor/impor cadangan JSON, hapus data/akun |
| **Antarmuka** | Tema neumorphism putih pastel aksen Hijau Flat Pastel tanpa gradasi, shadow neumorphism solid (token warna pusat, kontras teks AA), bahasa Indonesia + Inggris, konversi mata uang berkurs, ikon lokal tanpa CDN |

<details>
<summary><strong>Detail pencatatan: Catat Cepat, OCR, impor CSV</strong></summary>

### Catat Cepat

Ketik satu baris di tab Transaksi, misalnya `kopi 15rb gopay`. Parser lokal
(tanpa AI, jalan luring) mengisi pratinjau jenis, nominal, rekening, kategori,
keterangan, dan tanggal untuk ditinjau sebelum simpan.

- Tidak ada simpan otomatis. Yang ragu — dua nominal, rekening tidak disebut —
  dikosongkan dengan peringatan.
- Kategori eksplisit menang atas tebakan kata kunci:
  `bakpao dompet jajan 5000` masuk kategori Jajan bila ada.
- Bila kategori persis tidak ada, kamus sinonim Indonesia+Inggris mencari
  kategori pengguna yang paling mendekati. Yang sama dekatnya dikosongkan.
- Teks dari aplikasi lain bisa dibagikan ke MyDuit (share-target) dan
  mendarat di kolom yang sama untuk ditinjau.
- Sesudah tersimpan, sisa anggaran kategori bulan ini dibalas bila ada.
  Toast menyediakan tombol Urungkan.
- Favorit maks 12 chip sekali ketuk; hanya mengisi pratinjau, tidak pernah
  menyimpan sendiri. Tersimpan lokal per perangkat per pengguna, tidak masuk
  sinkronisasi, terhapus saat keluar akun.

### Pindai struk (OCR)

- Tesseract.js di perangkat, atau Gemini API dengan kunci milik pengguna.
- Mesin lokal disiapkan selagi daring, lalu pindai berikutnya berjalan luring.
- Teks yang tidak terbaca yakin dikosongkan dengan peringatan — bukan garble.
- Validasi matematika: item + pajak/layanan − diskon/voucher dicocokkan ke
  total tercetak (toleransi Rp100). Selisih disorot dengan pesannya; nominal
  tidak pernah diubah diam-diam dan simpan tidak diblokir.

### Impor mutasi CSV

- CSV generik di menu Cadangan Data; PDF mutasi tidak didukung.
- Berkas dibaca lokal di perangkat, tidak diunggah ke mana pun.
- Pemisah, kop/footer bank, dan pemetaan kolom ditinjau di pratinjau.
  Nominal dan tanggal format Indonesia maupun internasional dikenali.
- Baris gagal dan duplikat ditandai, default tidak ikut. Pindah saldo
  antar-rekening sendiri bisa ditandai untuk dilewati.
- Kategori manual atau dari aturan kata kunci lokal. Saldo sebelum/sesudah
  ditampilkan; impor yang membuat saldo akhir minus diblokir.
- Batas 2 MB dan 500 baris per impor.

</details>

<details>
<summary><strong>Detail anggaran, utang, dan sinkronisasi</strong></summary>

### Anggaran dan sisa aman

- **Belum dialokasikan** = pemasukan sejati tercatat bulan ini (pinjaman/terima piutang di luar) − total batas
  anggaran. Rollover tidak dihitung di sini; hasil bisa minus dan tidak
  pernah dikarang dari saldo.
- **Rollover**: sisa tersedia kategori bergeser ke bulan berikutnya, berantai
  maks 12 bulan selama anggaran ada tiap bulan. Kelebihan belanja ikut
  mengurangi jatah bulan ini; jeda sebulan berarti mulai bersih.
- **Sisa Aman Belanja** di layar Rekening: satu angka, jatah harian tambahan
  di luar anggaran, rincian komponen, perkiraan kewajiban bulan depan, dan
  strip tagihan terdekat. Piutang tampil terpisah.
- **Rekonsiliasi**: masukkan saldo nyata di modal edit rekening untuk melihat
  selisihnya. Data berubah hanya lewat tombol Simpan.

### Utang, cicilan, piutang

- Yang sudah lunas bisa disembunyikan dari daftar utama.
- Pembayaran sebagian, pelunasan, dan potongan cicilan didukung.
- Piutang baru wajib memilih sumber dana bersaldo cukup; saldo dipotong tepat
  sekali. Mengedit piutang lama tidak memotong lagi.
- Tanggal diberikan bisa tanggal lampau, tidak boleh masa depan. Daftar
  menampilkan tanggal + umurnya; koreksi tanggal menggeser transaksi beri
  yang cocok unik tanpa memotong saldo lagi.
- Jatuh tempo non-cicilan opsional: kosong tampil "Tanpa jatuh tempo" dan
  tidak ditandai terlambat.

### Sinkronisasi dan konflik

- Indikator status terlihat: tersinkron, menyinkronkan, menunggu N, luring,
  gagal, atau konflik. Keadaan diturunkan dari antrean nyata.
- Sinkronisasi jalan saat aplikasi dibuka, kembali fokus/terlihat, berkala
  selagi terlihat, kembali daring, dan langsung sesudah mencatat.
- Jeda acak lebar hanya untuk kembali daring — satu-satunya pemicu yang bisa
  serentak massal. Tarikan data delta berkursor; kegagalan di-backoff.
  Antrean dikirim batch maks 100 operasi per permintaan.
- Konflik tidak pernah dihapus otomatis. Halaman khusus menjelaskan alasan
  server dan menyediakan pilihan versi saya atau versi server. Memilih
  versi server juga menghapus baris lokal ciptaan operasi yang ditolak
  (mis. aset/transaksi investasi baru) supaya tidak tersisa data hantu;
  beli aset baru yang ditolak karena saldo kurang bisa dicoba lagi dari
  halaman konflik sesudah saldo cukup.
- Pemeriksaan data: duplikat, transaksi tanpa kategori, konflik sinkronisasi.

</details>

## Analisis keuangan

Tab Statistik: **Posisi · Arus Kas · Ketahanan · Beban Utang**, plus insight
deskriptif. Cakupan data selalu ditampilkan. Tanpa vonis sehat/boros.

### Tiga kelas arus

| Kelas | Isi | Savings rate |
| --- | --- | --- |
| Konsumsi | Pengeluaran hidup sehari-hari | Masuk |
| Neraca | Pokok utang, piutang, pinjaman masuk, transfer sendiri | Di luar |
| Biaya keuangan | Bunga/admin/denda yang terdeteksi | Masuk |

<details>
<summary><strong>Definisi persis tiap angka dan patokannya</strong></summary>

| Angka | Definisi | Patokan |
| --- | --- | --- |
| Kekayaan bersih | Saldo rekening aktif + sisa piutang − sisa utang/cicilan | — |
| Tren posisi 6 bulan | Perkiraan mundur dari posisi sekarang memakai arus sejati tiap bulan | — |
| Savings rate | (Pemasukan tercatat sejati − konsumsi − biaya) / pemasukan tercatat sejati; tren 3/6/12 bulan penuh, bulan berjalan terpisah | Tanpa vonis |
| Baseline penghasilan | Persentil 25 pemasukan sejati 6 bulan penuh terakhir | Penghasilan tidak tetap |
| Kewajiban pasti | Cicilan/utang terjadwal jatuh tempo bulan ini + bulan depan | Jadwal tercatat |
| Dana darurat | (Saldo − kewajiban bulan ini) / (rata-rata pengeluaran wajib 3 bulan penuh + cicilan/kewajiban rutin per bulan); penanda wajib bisa diubah, lokal per perangkat | Rentang edukasi OJK 3–6x lajang, 6–12x bertanggungan |
| Rasio cicilan | Cicilan per bulan / rata-rata pemasukan sejati 3 bulan penuh; konsumtif dipisah bila terdeteksi | Batas atas edukasi OJK 30% — bukan target |
| Tagihan tepat waktu | Tanggal bayar vs jatuh tempo periode yang dibayar, utang sendiri saja, riwayat 6 bulan | Data tercatat |
| Hari tanpa utang baru | Hari sejak utang baru terakhir tercatat | Data tercatat |
| Rata-rata harian | Pengeluaran sejati (konsumsi + biaya) / hari yang sudah berlalu; arus utang/piutang terpisah | — |
| Sisa aman belanja | Saldo − kewajiban s.d. akhir bulan − cadangan anggaran di luar kewajiban itu; jatah harian = sisa aman / sisa hari, tambahan di luar anggaran | — |

Catatan definisi:

- Disebut "pemasukan tercatat" karena data tidak tahu kotor/bersih.
- Bunga yang menyatu di cicilan tanpa catatan terpisah tidak bisa dipisahkan;
  pembayaran cicilan tercatat masuk neraca apa adanya.
- Aset di luar rekening dan utang tak tercatat tidak masuk angka mana pun.
- Anti dobel sisa aman: hanya anggaran berkategori kewajiban
  (tagihan/cicilan/utang/sewa) yang dianggap tumpang tindih dengan kewajiban
  bulan ini; anggaran lain dicadangkan penuh. Komponennya tampil di rincian panel.
- Statistik dan zero-based memakai definisi sejati yang sama: pinjaman masuk
  dan terima piutang bukan pemasukan bebas; bayar utang bukan pengeluaran.
- Piutang lewat tempo ditampilkan terpisah di Posisi tanpa potongan karangan;
  bayar utang lebih dari tagihannya tercatat sebagai biaya keuangan.

</details>

## Keamanan dan privasi

- **Backend produksi**: Supabase Auth (Google) + PostgreSQL Row Level Security
  per pengguna. Firebase Hosting hanya menyajikan berkas aplikasi.
- **Tanpa login bank**. Impor CSV dibaca lokal, tidak diunggah.
- **Data bisa dibawa pergi**: ekspor/cadangan JSON, hapus data/akun tersedia.
  Data tidak dijual.
- **Kunci aplikasi lokal**: PIN 6 digit atau pola 3×3, hash PBKDF2 tersalt,
  masa tunggu sesudah 5 kali salah.
- Rincian: [kebijakan privasi](https://myduit001.web.app/privacy.html) ·
  [ketentuan layanan](https://myduit001.web.app/terms.html).

> [!WARNING]
> Penyimpanan lokal per perangkat tidak ikut sinkron: favorit Catat Cepat,
> penanda kategori wajib, urutan rekening, aturan kata kunci CSV, dan kunci
> Gemini OCR milik pengguna.

## Status dan batasan

| Hal | Keadaan |
| --- | --- |
| Produksi | Supabase + Firebase Hosting, belum dibuka publik massal |
| Varian Firestore | Pengujian dan rilis unduhan pribadi |
| Belum selesai | Uji konflik dua perangkat nyata; RLS dua JWT nyata |

- Analisis hanya sebaik data yang dicatat.
- Tren posisi adalah perkiraan; koreksi saldo manual tidak tertangkap.
- Panel analisis membaca maks 1.000 transaksi 12 bulan terakhir.
- Angka analisis adalah edukasi, bukan skor resmi lembaga mana pun.

## Untuk pengembang

<details>
<summary><strong>Teknologi, struktur, dan arsitektur</strong></summary>

| Bagian | Teknologi |
| --- | --- |
| Antarmuka | React 19, Vite 6, Tailwind CSS v4 |
| PWA | vite-plugin-pwa, Workbox |
| Backend | Supabase Auth, PostgreSQL, RLS, RPC |
| Lokal | IndexedDB, antrean outbox |
| Hosting | Firebase Hosting |
| OCR | Tesseract.js, Gemini API opsional |
| Laporan | Chart.js, jsPDF, SheetJS |

```mermaid
flowchart LR
  A[Perangkat<br>IndexedDB + outbox] -->|daring: batch maks 100 op| B[Supabase<br>Auth + PostgreSQL RLS]
  B -->|delta berkursor| A
  C[Firebase Hosting] -->|berkas aplikasi| A
```

```text
desktop/       Pembungkus Electron untuk Windows
mobile/twa/    Pembungkus Android Trusted Web Activity
public/        Ikon, font lokal, privasi, ketentuan
src/           Kode aplikasi React
supabase/      Migrasi PostgreSQL, RLS, RPC, uji skema
docs/          Rancangan dan status migrasi
scripts/       Skrip bantu
services/      Layanan pendamping (mis. OCR Python)
```

</details>

<details>
<summary><strong>Jalan lokal, pengujian, deploy, rollback</strong></summary>

Prasyarat: Node.js 20+ dan npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Isi `.env.local` sesuai backend: Supabase memakai `VITE_BACKEND=supabase`,
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Firestore memakai konfigurasi
Firebase dan `VITE_FIREBASE_DATABASE_ID` bila bukan `(default)`.
Nilai rahasia tidak pernah dicantumkan di repo.

| Perintah | Kegunaan |
| --- | --- |
| `npm run check` | Pengujian, lint, build |
| `npm run build` | Build ke `dist/` |
| `npm run test:platform` | Cek Supabase produksi tanpa menulis data |
| `npm run deploy:cutover` | Deploy produksi Supabase |
| `npm run deploy:hosting` | Varian Firestore — bukan deploy produksi |

Sebelum deploy: bandingkan versi live dengan build repo, pastikan
`.env.local` lengkap, verifikasi hash bundle live sama dengan `dist/` lokal.
Bila live punya fitur yang tidak ada di repo, berhenti — jangan menimpa.

**Rollback**: worktree bersih dari commit titik kembali, salin `.env.local`
lengkap, build, pastikan nama bundle persis bundle live titik kembali
(beda hash = berhenti), deploy ulang `deploy:cutover`, verifikasi root 200 +
bundle + demo tanpa page error + CSP/HSTS, lalu hapus worktree dan salinan
env. Paket analisis tidak memakai migrasi, jadi rollback tidak menyentuh data.

</details>

Dokumentasi lain:
[migrasi Supabase](docs/MIGRASI-SUPABASE.md) ·
[kontribusi](CONTRIBUTING.md) ·
[font ikon lokal](public/fonts/README.md)

## Lisensi

[MIT](LICENSE)
