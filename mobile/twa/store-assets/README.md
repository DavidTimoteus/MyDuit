# Aset listing Play Store MyDuit

Dibuat 26 Nov 2026 (mode otonom). Semua aset diverifikasi visual + dimensi,
bukan mockup — screenshot diambil dari build `dist/` ASLI yang sedang berjalan
dalam mode demo, feature graphic memakai ikon asli + salah satu screenshot itu.

## File

| File | Ukuran | Isi |
|---|---|---|
| `feature-graphic.png` | 1024×500 | Ikon asli + nama + tagline + mockup HP berisi screenshot Transaksi |
| `screenshot-transaksi.png` | 1080×1920 | Tab Transaksi (daftar transaksi demo, Rp) |
| `screenshot-statistik.png` | 1080×1920 | Tab Statistik (Pemasukan/Pengeluaran/Saldo Bersih + grafik Tren) |
| `screenshot-budget.png` | 1080×1920 | Tab Budget, sub-tab Budget (total + kartu anggaran per kategori) |
| `screenshot-utang.png` | 1080×1920 | Tab Utang & Cicilan (Kredit Motor Honda, progres 67%) |

## Cara membuat (bisa diulang)

1. Serve `dist/` di `http://127.0.0.1:8932/` lewat `work/serve.mjs` — server ini
   mengganti link Google Fonts di `index.html` dengan `work/fonts/fonts.css`
   lokal (font Manrope + Material Symbols Outlined yang SAMA PERSIS dengan
   yang dimuat perangkat asli dari CDN). Tanpa ini ikon tampil sebagai teks
   mentah (ligature) karena headless shell di VM tidak mencapai internet.
2. Jalankan `work/shot.mjs` (Node + CDP ke chrome-headless-shell): set
   `localStorage` `myduit:mock_user=1`, `myduit:bahasa=id`,
   `myduit:negara=ID` (negara manual = cara app menampilkan Rp; di HP
   Indonesia deteksi otomatis sudah memilih ID), viewport HP 540×960 @2x,
   klik tiap tab, screenshot PNG.
3. Feature graphic: jalankan `work/make-feature-graphic.py` (butuh
   `work/Manrope.ttf` — unduh via `work/fetch-fonts.sh` bila belum ada),
   lalu screenshot 1024×500 via chrome-headless-shell dari
   `work/feature-graphic.html` yang dihasilkan.

## Catatan jujur

- Data di screenshot adalah **data demo** (`mockData.js`: ayam geprek,
  Gaji November, BCA Utama, Kredit Motor Honda) — realistis tapi bukan data
  pengguna sungguhan. Play tidak melarang screenshot demo selama menampilkan
  UI asli aplikasi.
- Kurs tampil memakai **kurs cadangan offline** (1 USD = Rp16.800) karena VM
  tidak mencapai internet; di perangkat asli kurs live dimuat normal.
  Semua nominal di screenshot sudah dalam Rupiah (basis demo = IDR).
- Tablet 7" & 10" belum dibuat (opsional, direkomendasikan Play).
- Skrip + font + HTML sumber tersimpan di `work/` supaya aset bisa
  dibuat ulang kapan pun setelah ada perubahan UI.
