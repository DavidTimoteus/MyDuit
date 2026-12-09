# Keamanan MyDuit — matriks bukti

Dokumen ini bukan sertifikat dan bukan klaim lulus penuh. Status hanya
**lulus** bila ada bukti uji/konfigurasi yang disebut; selain itu
**gagal** atau **belum terbukti**.

## Standar persis yang dipakai

- OWASP Application Security Verification Standard (ASVS) **5.0.0**,
  target **Level 2** (253 syarat kumulatif L1+L2). Penilaian ini memetakan
  kontrol yang relevan; **belum** menilai seluruh 253 syarat satu per satu,
  jadi status ASVS L2 penuh: **belum terbukti**.
- OWASP API Security Top 10 **2023** untuk API1–API10.
- OWASP Top 10 **2021** untuk kategori risiko web.
- Skill yang dipakai: `security-api-security`, `3595_myduit`,
  `0592_postgres-ops`, `0254_test-driven-development`, `ponytail`,
  `0487_commit`.

## Model ancaman (STRIDE ringkas)

| Ancaman | Contoh | Kontrol | Status/bukti |
|---|---|---|---|
| Spoofing | JWT palsu, sesi curian | Google OAuth PKCE, token wajib, anon ditolak | Sebagian: JWT palsu ditolak uji platform; MFA org belum terbukti |
| Tampering | IDOR, mass assignment, edit saldo langsung | RLS+FORCE RLS, FK komposit, RPC allowlist, direct CRUD ditutup | Lulus lokal PGlite 245/245; dua JWT nyata belum terbukti |
| Repudiation | Hapus data tanpa jejak | `mutasi_log`, `audit_keamanan` migrasi 0034 | Belum live: 0034 belum di-apply produksi |
| Information disclosure | Baca data user lain, log sensitif, secret di bundle | RLS per `user_id`, galat server disanitasi, log render tanpa objek galat | Sebagian: dua JWT nyata dan pentest belum ada |
| Denial of service | Loop op, payload raksasa | Batas impor 10.000 baris, berkas 15 MB, batas 300 op/menit/user di 0034 | Belum live untuk batas op; rate limit Supabase Auth/API belum terverifikasi |
| Elevation of privilege | Fork menimpa produksi, action pihak ketiga berubah | Branch protection, CODEOWNERS, workflow fork wajib persetujuan, action dipin SHA | Lulus konfigurasi repo; MFA GitHub belum terbukti |

## Matriks kontrol

| Kontrol | Status | Bukti |
|---|---|---|
| Header live CSP/HSTS/nosniff/frame/COOP | Lulus | `curl -sI https://myduit001.web.app/` 10 Des 2026; CSP tanpa jsDelivr di script/worker |
| Auth PKCE + tanpa token ditolak | Lulus kode/tes | `supabaseKeamanan.test.mjs`, uji platform anon/JWT palsu ditolak |
| RLS/IDOR/mass assignment/injeksi payload | Lulus lokal | `node supabase/tests/uji-skema.mjs`: 245 lulus, 0 gagal, termasuk payload SQL/XSS sebagai teks |
| RLS dua user JWT nyata | **Belum terbukti** | `SUPABASE_TEST_JWT` kosong; uji PGlite bukan bukti platform |
| Direct insert/update/delete anon | Lulus | Uji platform: ditolak 401/42501 |
| Secret service-role di klien/repo | Lulus pemindaian | Tidak ditemukan; Edge Function hanya membaca env server |
| XSS sink berbahaya | Lulus pemindaian kode | Tidak ada `dangerouslySetInnerHTML`/`innerHTML=`/`eval`/`document.write` di `src` non-tes |
| CodeQL | Lulus run terakhir sebelum pengerasan ini | Run `48365797442` success; alert code-scanning terbaca 0 |
| Dependabot | Sebagian | Konfigurasi npm+Actions ada; vulnerability alerts diaktifkan via API (204); sesudah pemindaian, GitHub melaporkan 112 kerentanan di branch default (3 critical, 63 high, 36 moderate, 10 low) — **gagal bersih** |
| `npm audit` | **Gagal dijalankan** | Registry policy 403 `policy_denied`; bukan bukti bersih |
| OSV dependensi | **Gagal bersih** | 1.153 paket unik dipindai OSV: 55 advisory. DOMPurify diperbaiki 3.4.17→3.5.1. Sisa terutama transitive firebase/firebase-tools/vite (`@grpc/grpc-js`, `websocket-driver`, `tar`, `glob`, `minimatch`, `qs`, `cross-spawn`, `ws`, `uuid`, `terser`, `@opentelemetry/core`) dan `xlsx` 0.20.3 |
| GitHub Actions pin SHA | Lulus | Semua `uses:` dipin commit 40 hex; tes `keamananHeader` menjaga |
| Audit log sensitif | Sebagian | `mutasi_log` live; `audit_keamanan` baru di migrasi 0034 belum apply |
| Retensi/purge soft-delete | **Belum live** | `purge_soft_delete` retensi minimum 90 hari di 0034, lulus PGlite, belum apply/schedule |
| Hapus akun login | **Belum live** | `supabase/functions/hapus-akun/index.ts` ada; belum deploy, secret server belum dikonfigurasi, UI belum disambungkan |
| Rate limit/abuse | **Belum live** | Trigger 300 op/menit/user di 0034 lulus PGlite; limit Auth/API Supabase belum diverifikasi |
| Backup-restore drill | Lulus lokal | `drillCadangan.test.mjs`: ekspor→petakan→verifikasi; restore server/PITR belum diuji |
| Backup/PITR Supabase Free | **Belum terbukti** | Tidak diverifikasi dari dashboard; jangan dianggap ada |
| Enkripsi transit | Lulus | HTTPS/HSTS live |
| Enkripsi at-rest | **Belum terbukti mandiri** | Klaim penyedia, belum dibuktikan dari dashboard |
| Consent Google publik | **Gagal go-public** | Masih mode Testing |
| Sertifikasi formal | **Tidak ada** | Perlu auditor/pentester independen dan retest |

## Urutan penutupan

1. Apply migrasi 0034 di dashboard, lalu verifikasi penanda/platform dan
   jadwalkan purge berkala.
2. Deploy Edge Function hapus akun dengan secret server, sambungkan UI,
   uji akun sekali pakai.
3. Uji dua JWT user nyata + konflik dua perangkat nyata.
4. Naikkan dependensi transitive yang masih advisory atau buktikan tidak
   terjangkau di bundle produksi; ulangi OSV sampai bersih atau risiko
   diterima tertulis.
5. Verifikasi MFA GitHub/Supabase, rate limit Auth/API, backup/PITR.
6. Pentest independen terhadap ASVS 5.0.0 L2, remediasi, retest.
