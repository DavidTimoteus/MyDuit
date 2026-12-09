# Prompt Fable — Audit dan Saran Cutover MyDuit

Fable hanya memberi audit dan saran. Fable tidak menulis repo, tidak membaca
skill Sye, tidak commit, tidak deploy, dan tidak mengubah data.

Audit progres cutover MyDuit Firestore -> Supabase pada branch
`feat/cutover-supabase` dari bahan yang diberikan Boss/Sye. Jangan percaya
klaim progres; nilai bukti kode, diff, tes, dan CI yang tersedia.

Fokus tercepat menuju full Supabase yang aman:
1. V-04 IndexedDB per-UID.
2. V-05 operasi tanpa token dan fallback anon.
3. V-03 implicit-flow hash vs PKCE.
4. V-02 auth Supabase tersambung.
5. Mutasi db.js, laporan/statistik, backup/restore.
6. V-06/V-11 saldo impor dan blocker baris bermasalah.
7. V-08/V-10 insert langsung dan pull menimpa op lokal.
8. Uji RLS/RPC/konflik dua perangkat dan kriteria cutover.

Keluaran wajib:
- Verdikt singkat: lanjut / lanjut dengan syarat / berhenti.
- Temuan terurut severity dengan bukti dan dampak.
- Saran perbaikan paling kecil dan tercepat untuk Sye eksekusi.
- Urutan kerja berikutnya dan tes yang membuktikan selesai.
- Pisahkan Terverifikasi / Inferensi / Belum diketahui.
