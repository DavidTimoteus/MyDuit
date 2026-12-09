# MyDuit

An **offline-first** personal finance Progressive Web App (PWA) crafted with tactile **Claymorphism & Neumorphism UI**, built with **React 19, Vite, Tailwind CSS v4, and Firebase (Auth & Firestore)** — engineered for instant local logging, historical-FX currency viewing, smart receipt OCR, and clean vector PDF reporting.

- **Live Web App**: [https://myduit001.web.app](https://myduit001.web.app)
- **Privacy Policy**: [https://myduit001.web.app/privacy.html](https://myduit001.web.app/privacy.html)
- **Terms of Service**: [https://myduit001.web.app/terms.html](https://myduit001.web.app/terms.html)

---

## Key Features

- **Offline-First Cloud Sync**: Record income, expenses, transfers, budgets, and debt payments even without internet connectivity. Data persists locally in IndexedDB and syncs cleanly with Cloud Firestore when online.
- **Historical-FX Money Changer (Lens-Only Architecture)**:
  - Choose your account's base accounting currency when starting with an empty ledger (`IDR Rp`, `USD $`, or any supported world currency).
  - Switch your display & PDF export currency lens at any time without rewriting database records.
  - Every new transaction captures an immutable light `kursSnapshot` on creation so historical records retain their creation-date conversion value while new records and live account balances convert at live exchange rates.
- **Bilingual Interface (`English` & `Bahasa Indonesia`)**: Switch UI language seamlessly alongside currency lens selection with shared locale rules and Latin-safe vector PDF exports.
- **Multi-Account & Transfer Management**: Separate bank accounts, e-wallets, and cash with automatic balance updates, negative balance warnings, and per-account mutation audit logs.
- **Smart Receipt OCR**: Scan receipts via camera or upload using local on-device **Tesseract.js** OCR or optional bring-your-own **Gemini AI** Vision API key. Both engines extract total, date, time, merchant, items, category, payment source, and order reference; scans can be cancelled, HEIC files get a clear format message, and icon fonts are runtime-cached for offline use.
- **Monthly Budgets & Debt Tracking**: Set category spending limits per month, track burn rate per day, and manage payables/receivables with partial or full installment payments.
- **Vector PDF Reports & Complete Backup/Account Deletion**: Generate multi-page client-side PDF reports via **jsPDF**, export/import full JSON backups (including legacy `.xlsx` migration), or permanently wipe data and delete the Google-linked account from inside **Cadangan & Pulihkan**.
- **Backup Normalization & Data Check**: Export/restore automatically deduplicates legacy-schema documents, relinks debt payments by `utangId`, and drops orphan mutation logs; **Periksa Data** surfaces exact-duplicate transactions and uncategorized entries for manual review.
- **Receivables (Piutang)**: Track money lent to others alongside debts, with installment schedules, repayments, and a PIUTANG transaction marker.
- **Discounted Installment Payments**: Pay less than the billed installment (e.g. a marketplace discount) and mark the bill settled in full — cash paid, settled credit, and discount are recorded separately.

---

## Multi-Platform Support

| Platform | Distribution Target | Status |
| :--- | :--- | :--- |
| **Web / Mobile PWA** | Browser & Installable PWA (`https://myduit001.web.app`) | Live (`v2.3.0`) |
| **Android (Play Store)** | Trusted Web Activity via Bubblewrap (`mobile/twa/`, `.aab` / `.apk`) | Wrapper, Checklist & Release Workflow Ready |
| **Windows Desktop** | Standalone Electron App (`desktop/`, `.exe` Setup & Portable) with Google OAuth | Wrapper & Release Workflow Ready |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | [React 19](https://react.dev/) + [Vite 6](https://vite.dev/) + [@vite-pwa](https://vite-pwa-org.netlify.app/) |
| **Styling** | [Tailwind CSS v4](https://tailwindcss.com/) + Custom Claymorphism / Neumorphism Tokens |
| **Backend & Sync** | Production (live since 9 Dec 2026): Supabase Auth (Google OAuth PKCE) + Postgres with Row Level Security and an offline outbox, built with `VITE_BACKEND=supabase` via `npm run deploy:cutover`. Firebase Hosting still serves the app; the Firestore build remains the frozen personal/testing variant |
| **Receipt OCR** | [Tesseract.js](https://tesseract.projectnaptha.com/) (Local) & Optional [Google Gemini API](https://ai.google.dev/) |
| **Charts & PDF** | [Chart.js](https://www.chartjs.org/), [jsPDF](https://github.com/parallax/jsPDF), [jspdf-autotable](https://github.com/simonbengtsson/jsPDF-AutoTable) |
| **Spreadsheets** | [SheetJS (xlsx)](https://sheetjs.com/) |

---

## Project Structure

```text
├── .github/workflows/          # CI verification + Windows EXE & Android TWA release workflows
├── desktop/                    # Windows Electron wrapper + OAuth loopback + installer config
├── mobile/twa/                 # Android Bubblewrap TWA manifest & Google Play submission checklist
├── public/                     # Static PWA icons, privacy.html, terms.html, .well-known/assetlinks.json
├── src/
│   ├── components/             # Shell layout, clay/neu primitives, currency onboarding & FX lens notices
│   ├── features/
│   │   ├── auth/               # Firebase Authentication gate & Google sign-in hook
│   │   ├── backup/             # JSON backup/restore, XLSX migration, full account/data deletion
│   │   ├── budget/             # Multi-account wallet cards, balance mutation log, monthly budgets
│   │   ├── laporan/            # Vector jsPDF financial report generator & export modal
│   │   ├── statistik/          # Interactive Chart.js trend charts & deterministic analytics rules
│   │   ├── transaksi/          # Transaction list, bulk actions, modal form, calculator & OCR scanner
│   │   └── utang/              # Payable/receivable tracking & installment payment flows
│   ├── lib/                    # Firestore CRUD, historical-FX rate helpers, currency/locale formatters, i18n
│   └── styles/                 # Design system CSS variables, tokens & contract tests
├── firebase.json               # Hosting headers, rewrites & named Firestore DB routing
├── firestore.rules             # Per-user security rules with schema & kursSnapshot validation
└── vite.config.js              # Vite chunks, PWA manifest & workbox offline caching
```

---

## Local Development

### 1. Prerequisites
- **Node.js 20+** and **npm**
- A Firebase project with **Google Authentication** enabled and **Cloud Firestore** created

### 2. Clone & Install
```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Firebase project credentials:
```bash
cp .env.example .env.local
```

```env
VITE_FIREBASE_API_KEY=your_firebase_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
VITE_FIREBASE_DATABASE_ID=(default)
```

> **Note**: In `.env.local`, set `VITE_FIREBASE_DATABASE_ID` to `(default)` or your named Firestore database ID matching `firebase.json`.

### 4. Run Dev Server & Quality Checks
```bash
# Start local development server at http://localhost:5173
npm run dev

# Run all 20+ automated unit/contract tests, ESLint, and production build
npm run check

# Build production bundle into dist/
npm run build
```

---

## Backend Supabase (cutover, di belakang flag)

Backend Supabase dibangun di branch `feat/cutover-supabase`, aktif bila
`VITE_BACKEND=supabase`, dan LIVE di produksi sejak 9 Des 2026 23:11 WIB
(login Google + data + panel terverifikasi; belum publik massal —
consent Google masih mode testing). Sudah ada: auth Google PKCE, baca akun/kategori/transaksi/
budget/utang, transaksi bulanan Budget, laporan bulanan, dan statistik dari data lokal per-UID, lapisan mutasi outbox
(`src/lib/supabaseMutasi.js`: transaksi, akun, kategori, utang, budget,
pindah saldo, bayar utang — op idempoten diantre dulu, baris lokal
optimistis, saldo/sisa lokal disesuaikan), facade mutasi
(`src/lib/supabaseFacade.js`) yang menyambungkan semua tulisan UI di
`db.js` ke lapisan outbox itu saat flag aktif — termasuk koreksi saldo,
hapus pindah saldo, dan hapus pembayaran utang lewat RPC khusus migrasi
`202612090005` — impor backup ternormalisasi
dengan blocker baris bermasalah, ekspor backup + Periksa Data dari data
lokal Supabase (format berkas sama; pulihkan di mode Supabase hanya lewat
impor Supabase, tanpa menyentuh Firestore), perlindungan pull agar baris
ber-op tertunda/konflik tidak tertimpa server, resolusi konflik manual
di Periksa Data ("Buang Konflik, Pulihkan dari Server": konflik dibuang,
kursor akun/utang direset, pull menimpa saldo/sisa lokal dengan nilai
server), anti-duplikat struk
(`ref_struk`, migrasi `202612090006`: kolom + indeks parsial per pengguna,
RPC transaksi menulisnya, pencarian duplikat dari data lokal per-UID,
impor/ekspor backup mempertahankannya), riwayat koreksi saldo
(`mutasi_log`, migrasi `202612090007`: append-only ditulis server di RPC
koreksi, klien hanya membaca baris miliknya, ikut pull + ekspor backup +
menu Budget), hapus total data Supabase (RPC `hapus_semua_data`, migrasi
`202612090008`: konfirmasi persis, hanya baris pemilik, akun login tetap
ada, data lokal per-UID dibersihkan sesudah server sukses), basis mata
uang di profil Supabase (`mata_uang` + penanda `mata_uang_ditetapkan`,
migrasi `202612090009`: pilihan sinkron antar-perangkat, default IDR tidak
mengunci onboarding akun kosong, fallback lokal saat offline/server belum
migrasi), insert langsung ke tabel data ditutup (migrasi `202612090010`:
impor backup lewat RPC `impor_baris` dan pembuatan profil lewat RPC
`pastikan_profil`, keduanya memaksa `user_id` dari JWT), update dan delete fisik
langsung juga ditutup (migrasi `202612090015`/`202612090020`: hapus
resmi hanya soft-delete lewat RPC, jadi tombstone sync dan
saldo/sisa cache tidak dilewati; hapus kategori yang masih dipakai transaksi/budget ditolak server sebagai konflik dan budget tidak bisa menunjuk kategori terhapus, migrasi `202612090021`; op update/delete pada baris yang sudah soft-delete ditolak server sebagai konflik, migrasi `202612090022`; op transaksi juga tidak bisa mengedit/menghapus ulang transaksi terhapus, migrasi `202612090023`; hapus pembayaran yang baris pembayarannya sudah terhapus ditolak agar sisa/saldo tidak pulih dobel, migrasi `202612090024`; transaksi bertaut `utang_id` tanpa tautan pembayaran tidak bisa diedit/dihapus op umum agar sisa utang tidak drift, migrasi `202612090025`; edit total utang di bawah yang sudah terbayar ditolak server sebagai konflik agar kelebihan bayar tidak hilang diam-diam, migrasi `202612090026`; bayar utang/pindah saldo yang gagal deterministik dikembalikan server sebagai konflik/tidak_valid, bukan exception yang meracuni antrean outbox, migrasi `202612090027`; hapus pindah/pembayaran yang akun/utang pasangannya terhapus atau tautannya tidak cocok ditolak konflik tanpa menyentuh cache, dan koreksi saldo null tidak_valid bukan exception, migrasi `202612090028`; tautkan pembayaran impor yang pasangan utang/akun/status hapusnya tidak cocok ditolak server dan diblokir staging klien sebelum baris pertama, pasangan terhapus-duanya tetap sah, migrasi `202612090029`; payload op umum/transaksi yang tidak valid deterministik dikembalikan sebagai `tidak_valid` tersimpan di `sync_ops`, bukan exception peracuni antrean, migrasi `202612090030`; tabel/operasi di luar allowlist atau payload bukan objek JSON juga `tidak_valid` tersimpan, migrasi `202612090031`; impor ulang dengan pilihan rekening eksplisit memperbarui akun pasangan pembayaran-transaksi dan saldo_awal baris lama agar tautkan tidak gagal pasangan tidak cocok, migrasi `202612090032`; impor ulang mengoreksi baris pindah saldo lama yang tersimpan pengeluaran agar tidak melanggar transaksi_check, migrasi `202612090033`), saldo impor
dibangun ulang server (migrasi `202612090011`: kolom `saldo_awal`, RPC
`rebuild_saldo_cache` menghitung `saldo_cache = saldo_awal + delta
transaksi aktif`, `saldo_cache` dari berkas backup diabaikan, koreksi
saldo menggeser `saldo_awal`, selisih hasil rebuild memblokir status
impor selesai), peringatan data belum tersinkron di laporan (modal ekspor
PDF menampilkan jumlah op pending/konflik dari outbox per-UID sebelum
mencetak, dan peringatan yang sama dicetak di dalam PDF; gagal membaca
outbox ditampilkan sebagai status tidak bisa diperiksa, bukan dianggap
sudah sync), logout global Supabase (F-09: `scope=global` mencabut semua
sesi server, sesi + verifier PKCE dibersihkan, IndexedDB per-UID dihapus
sesudah keluar hanya bila tidak ada op pending/konflik — perubahan belum
sync dipertahankan terisolasi dan user diperingatkan sebelum keluar), callback OAuth gagal yang kembali ke layar login dengan pesan jelas (`error=access_denied` dsb. dibersihkan dari URL bersama verifier PKCE, deskripsi mentah dari URL tidak dipantulkan ke UI, kode sekali pakai yang gagal ditukar tidak tertinggal di URL), staging
impor yang memblokir referensi menggantung (F-10: transaksi/pembayaran yang
menunjuk akun, utang, atau transaksi pasangan yang tidak ada di backup, serta
pembayaran nominal tidak valid, menghentikan impor sebelum baris pertama
dikirim — tidak ada lagi penempatan diam-diam ke akun pertama; baris tanpa
akun dan pasangan pembayaran yang akunnya beda kini diselesaikan lewat
pilihan eksplisit user di preview backup — akun tujuan / akun pasangan —
diterapkan ke salinan data, file backup asli tidak diubah), dan
migrasi SQL + RLS/RPC di `supabase/` (uji PGlite termasuk hapus pembayaran
utang dan hapus pindah saldo multi-baris: atomik, idempoten, konflik versi,
penolakan user lain/anon; edit/hapus transaksi pembayaran utang dan pindah
saldo lewat op umum dilarang server + klien, migrasi `202612090012`, agar
sisa/saldo cache tidak rusak diam-diam; status utang diturunkan server dari
`sisa_cache` di semua jalur tulis + constraint backstop, migrasi
`202612090013`, jadi status `Lunas` tidak bisa disimpan dengan sisa > 0),
dan uji platform nyata
`npm run test:platform`
(F-04: anon ditolak membaca tabel/RPC di PostgREST produksi dan penanda
migrasi 0004–0014 diverifikasi ada di server (0012/0013 lewat RPC
`penanda_migrasi` migrasi `202612090014` yang memeriksa katalog guard,
trigger, dan constraint; anon ditolak, JWT membuktikan isinya; JWT palsu
bertanda tangan sampah juga ditolak 401 di RPC dan select); aman dijalankan ke produksi,
tidak menulis data; bagian JWT user nyata hanya jalan bila
`SUPABASE_TEST_JWT` diisi). Klien juga menjaga gerbang versi migrasi:
sebelum push/pull sinkron, impor backup, hapus total, dan buang konflik,
klien memanggil RPC `penanda_migrasi` dan menahan operasi (data lokal utuh)
bila server belum membuktikan migrasi versi 33 lengkap — deploy mode
Supabase sebelum `supabase/terapkan-0004-0033.sql` terpasang tidak menulis
lewat RPC lama.
Sinkronisasi berjalan saat aplikasi dibuka dan lagi saat koneksi kembali
online (tanpa menunggu reload), dengan penjaga anti-sync-dobel; sebelum
sync, sesi Supabase di-refresh proaktif bila access token kedaluwarsa atau
mendekati kedaluwarsa (F-09), dan token mati yang gagal di-refresh
dibersihkan alih-alih dipakai sync. Refresh bersamaan dengan refresh
token yang sama digabung jadi satu request (single-flight) supaya rotasi
refresh token Supabase tidak menolak pemanggil kedua.
Paginasi pull/hitung tidak berhenti di batas 1000 baris PostgREST: pull
delta menghabiskan semua halaman per tabel dalam satu sync (berhenti aman
bila baris tertunda menahan kursor), dan verifikasi impor menghitung baris
server lewat `count=exact`/`Content-Range`, bukan panjang array respons.
Deploy cutover produksi hanya lewat `npm run deploy:cutover` (menyetel
`VITE_BACKEND=supabase`, menjalankan `npm run check` yang build-nya ikut
mode Supabase, lalu deploy hosting `myduit001`); `deploy:hosting` biasa
tetap membangun Firestore dan bukan jalur cutover. Impor ulang backup
bersih terverifikasi di preview 9 Des 2026 (458 transaksi, 4 budget,
verifikasi server cocok), uji konflik dua sesi PGlite lulus
(edit-vs-edit, hapus-vs-edit, bayar cicilan sama), dan deploy cutover
produksi live terverifikasi 9 Des 2026 23:11 WIB. Masih belum terbukti:
uji konflik dua perangkat nyata + RLS dua JWT user nyata dan publikasi
consent Google sebelum go-public.
Rancangan dan status: `docs/MIGRASI-SUPABASE.md`.

## Contributing

Contributions, bug reports, and UI/localization improvements are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a Pull Request.

---

## License

Licensed under the [MIT License](LICENSE).
