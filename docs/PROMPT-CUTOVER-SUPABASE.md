# Prompt Percepatan Cutover MyDuit ke Supabase

Kerjakan cutover MyDuit Firestore -> Supabase sampai full Supabase, terus-menerus
tanpa menunggu audit atau konfirmasi rutin. Repo `~/workspace/myduit`, branch
`feat/cutover-supabase`.

Sebelum eksekusi: baca SOUL.md, AGENTS.md, MEMORY.md,
docs/MIGRASI-SUPABASE.md, docs/PERBAIKAN-LOKAL-AUDIT-20261209.md, dan audit
independen branch perbaikan. Skill First wajib: skill_search scope luas satu
kata (database, sync, offline, auth, migration, security, testing, postgres,
ui), baca SKILL.md relevan, ikuti, dan laporkan skill yang benar-benar dipakai.

Urutan kerja:
1. V-04 IndexedDB outbox/lokal per-UID + hapus lokal saat logout.
2. V-05 tolak operasi Supabase tanpa token; jangan fallback anon.
3. V-03 hapus implicit-flow hash; PKCE satu-satunya jalur.
4. V-02 auth utama Supabase tersambung ke layar login.
5. Mutasi db.js akun/kategori/transaksi/budget/utang/piutang via outbox/RPC.
6. Laporan/statistik/backup/restore membaca-menulis Supabase.
7. V-06/V-11 saldo impor dibangun ulang dan baris bermasalah memblok.
8. V-08/V-10 tutup insert langsung dan pull menimpa op lokal.
9. Uji platform: RLS dua JWT, anon ditolak, RPC idempoten/base_version,
   injeksi payload, konflik dua perangkat.
10. Impor ulang data, verifikasi server per akun/utang, cutover, deploy,
    tes live, rollback siap.

Tiap potongan: tes dulu/gagal dulu bila bug, implementasi terkecil yang benar,
npm run check, commit conventional Bahasa Indonesia, push branch. Jangan
deploy produksi setengah jadi, jangan hapus data, jangan tampilkan secret,
jangan klaim selesai tanpa bukti live. Laporkan commit, tes, skill, blocker.
