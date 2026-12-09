# Prompt Audit Ulang MyDuit

Audit repo MyDuit branch `fix/perbaikan-audit-20261209` dan preview
`https://myduit001--audit-20261209-rcnckovf.web.app` secara independen.
Jangan percaya klaim laporan sebelumnya; buktikan dari kode, tes, CI, dan
perilaku runtime.

Periksa:
1. Fungsional: rekening pending, transaksi tambah/edit/hapus massal, pindah
   saldo, utang/piutang, budget, restore, impor Supabase, OCR.
2. Keamanan OWASP: auth/PKCE, RLS per user, FK antar-user, RPC, mass
   assignment, direct insert/update/delete, CSP/header, secret di klien.
3. Sync: outbox persisten, idempotency, konflik version, retry jaringan,
   pull cursor, soft-delete, dua perangkat bersamaan.
4. Data: UUID deterministik, budget, tautan pembayaran, verifikasi server,
   rekonsiliasi saldo dan sisa utang, baris tanpa akun/nominal nol.
5. UI/UX dan WCAG: 390/768/1024/1440px, target sentuh, keyboard/focus,
   label/kontras, overflow, state kosong/error/loading/offline.
6. GitHub: diff terhadap `main`, CI, commit, preview vs produksi.

Untuk tiap temuan tulis severity, bukti file/baris atau reproduksi, dampak,
dan perbaikan. Pisahkan Terverifikasi / Inferensi / Belum diketahui.
Jangan merge, deploy produksi, apply migrasi, atau mengubah data tanpa izin.
