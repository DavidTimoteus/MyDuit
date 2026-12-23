import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { galatOpDeterministik, kunciOpTertunda, namaDbOutbox } from './outbox.js'
import { bersihkanLokalSaatLogout, namaDbLokal, saringBarisTertunda, sinkronSupabase, tarikTabelPenuh } from './supabaseSync.js'
import { buatAdaptorSupabase, teksKeamananBackend, validasiPenandaMigrasi, VERSI_MIGRASI_MINIMUM } from './supabaseAdapter.js'
import * as auth from './supabaseAuth.js'

// V-04: IndexedDB per-UID, bukan nama global yang bocor antar akun.
assert.equal(namaDbOutbox('uid-a'), 'myduit-outbox-uid-a')
assert.equal(namaDbLokal('uid-a'), 'myduit-lokal-uid-a')
assert.notEqual(namaDbOutbox('uid-a'), namaDbOutbox('uid-b'))
assert.notEqual(namaDbLokal('uid-a'), namaDbLokal('uid-b'))
assert.throws(() => namaDbOutbox(''), /uid/i)
assert.throws(() => namaDbOutbox(null), /uid/i)
assert.throws(() => namaDbLokal(undefined), /uid/i)
assert.throws(() => namaDbLokal('  '), /uid/i)

// UID sesi: dari user.id, atau klaim sub JWT bila user tidak ikut tersimpan.
assert.equal(auth.uidDariSesi({ user: { id: 'uid-a' } }), 'uid-a')
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'uid-b' })).toString('base64url')}.y`
assert.equal(auth.uidDariSesi({ access_token: jwt }), 'uid-b')
assert.equal(auth.uidDariSesi(null), null)
assert.equal(auth.uidDariSesi({ access_token: 'bukan-jwt' }), null)

// V-03: implicit-flow hash sudah dihapus, PKCE satu-satunya jalur callback.
assert.equal(auth.sesiDariHash, undefined)
const shell = readFileSync(new URL('../components/Shell.jsx', import.meta.url), 'utf8')
assert.doesNotMatch(shell, /sesiDariHash/)

// V-05: operasi tanpa token ditolak di klien, tidak terkirim sebagai anon.
let fetchDipanggil = false
const adaptorTanpaToken = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: '',
  fetchFn: async () => { fetchDipanggil = true; return { ok: true, text: async () => '[]' } },
})
await assert.rejects(() => adaptorTanpaToken.daftarTransaksi(), /PERLU_LOGIN/)
await assert.rejects(() => adaptorTanpaToken.terapkanOp({ opId: 'o', id: 'i', data: {} }), /PERLU_LOGIN/)
assert.equal(fetchDipanggil, false)

// V-10: pull tidak menimpa baris yang masih punya op lokal tertunda, dan
// kursor tidak melompati baris yang dilewati.
const baris = [
  { id: '1', updated_at: '2026-12-09T01:00:00Z' },
  { id: '2', updated_at: '2026-12-09T02:00:00Z' },
  { id: '3', updated_at: '2026-12-09T03:00:00Z' },
]
const hasil = saringBarisTertunda('transaksi', baris, new Set(['transaksi:2']))
assert.deepEqual(hasil.simpan.map((r) => r.id), ['1', '3'])
assert.equal(hasil.kursorBaris.id, '1')
const semuaTertunda = saringBarisTertunda('transaksi', baris, new Set(['transaksi:1']))
assert.equal(semuaTertunda.kursorBaris, null)
const bebas = saringBarisTertunda('transaksi', baris, new Set())
assert.deepEqual(bebas.simpan.map((r) => r.id), ['1', '2', '3'])
assert.equal(bebas.kursorBaris.id, '3')


// V-02: auth Supabase tersambung — sesi dipetakan ke bentuk user UI
// (uid/email/displayName/photoURL) tanpa Firebase.
assert.deepEqual(
  auth.penggunaDariSesi({ access_token: 't', user: { id: 'uid-a', email: 'a@x.id', user_metadata: { full_name: 'A', avatar_url: 'https://x/a.png' } } }),
  { uid: 'uid-a', email: 'a@x.id', displayName: 'A', photoURL: 'https://x/a.png' },
)
const jwtPenuh = `x.${Buffer.from(JSON.stringify({ sub: 'uid-b', email: 'b@x.id', user_metadata: { name: 'B', picture: 'https://x/b.png' } })).toString('base64url')}.y`
assert.deepEqual(auth.penggunaDariSesi({ access_token: jwtPenuh }),
  { uid: 'uid-b', email: 'b@x.id', displayName: 'B', photoURL: 'https://x/b.png' })
assert.equal(auth.penggunaDariSesi(null), null)
assert.equal(auth.penggunaDariSesi({ access_token: 'bukan-jwt' }), null)
// Bundel Supabase tidak boleh menanam seluruh env (config Firebase ikut):
// env bawaan konfigurasiSupabase wajib disebut satu-satu.
const adapterSrc = readFileSync(new URL('./supabaseAdapter.js', import.meta.url), 'utf8')
assert.doesNotMatch(adapterSrc, /env = import\.meta\.env/)
const useAuthSrc = readFileSync(new URL('../features/auth/useAuth.js', import.meta.url), 'utf8')
assert.match(useAuthSrc, /konfigurasiSupabase/)
assert.match(useAuthSrc, /tukarKodePkce/)
const authScreenSrc = readFileSync(new URL('../components/AuthScreen.jsx', import.meta.url), 'utf8')
assert.match(authScreenSrc, /mulaiLoginGoogle/)

// V-10 lanjutan: SEMUA tipe op melindungi baris terkaitnya dari pull,
// termasuk akun yang saldonya disesuaikan optimistis dan baris konflik
// yang menunggu keputusan user (bukan hanya op antrean).
const kunci = kunciOpTertunda([
  { tipe: 'koreksi_saldo', data: { akunId: 'a1' } },
  { tipe: 'hapus_pindah_saldo', data: { transaksiId: 't1', dariId: 'a2', keId: 'a3' } },
  { tipe: 'hapus_pembayaran_utang', data: { transaksiId: 't2', pembayaranId: 'p1', utangId: 'u1', akunId: 'a4' } },
  { tipe: 'pindah_saldo', data: { transaksiId: 't3', dariId: 'a5', keId: 'a6' } },
  { tipe: 'bayar_utang', data: { transaksiId: 't4', pembayaranId: 'p2', utangId: 'u2', akunId: 'a7' } },
  { tipe: 'transaksi', id: 't5', data: { akun_id: 'a8', akun_lama_id: 'a9' } },
])
for (const k of ['akun:a1', 'transaksi:t1', 'akun:a2', 'akun:a3', 'transaksi:t2',
  'pembayaran_utang:p1', 'utang:u1', 'akun:a4', 'transaksi:t3', 'akun:a5', 'akun:a6',
  'transaksi:t4', 'pembayaran_utang:p2', 'utang:u2', 'akun:a7', 'transaksi:t5', 'akun:a8', 'akun:a9']) {
  assert.ok(kunci.has(k), `kunci pull harus memuat ${k}`)
}
const syncSrc = readFileSync(new URL('./supabaseSync.js', import.meta.url), 'utf8')
assert.match(syncSrc, /daftarKonflik\(pemilik\)/,
  'simpanBarisLokal harus ikut melindungi baris konflik dari pull')

// Basis mata uang profil Supabase: kolom profil.mata_uang + penanda
// ditetapkan (migrasi 0009) supaya pilihan sinkron antar-perangkat dan
// default IDR tidak mengunci onboarding akun kosong.
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: { mataUang: 'USD', ditetapkan: true }, adaDataLokal: false, provisional: 'IDR' }),
  { basis: 'USD', terkunci: true, perluTulis: false })
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: { mataUang: 'IDR', ditetapkan: false }, adaDataLokal: false, provisional: 'USD' }),
  { basis: 'USD', terkunci: false, perluTulis: false })
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: { mataUang: 'IDR', ditetapkan: false }, adaDataLokal: true, provisional: 'USD' }),
  { basis: 'IDR', terkunci: true, perluTulis: true })
// Nilai non-IDR tanpa penanda = sudah dipilih sebelum migrasi 0009.
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: { mataUang: 'SGD', ditetapkan: false }, adaDataLokal: false, provisional: 'IDR' }),
  { basis: 'SGD', terkunci: true, perluTulis: true })
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: null, adaDataLokal: true, provisional: 'USD' }),
  { basis: 'IDR', terkunci: true, perluTulis: true })
assert.deepEqual(
  auth.putuskanBasisProfil({ profil: { mataUang: 'x!', ditetapkan: true }, adaDataLokal: false, provisional: 'IDR' }),
  { basis: 'IDR', terkunci: false, perluTulis: false })

// Baca/tulis profil butuh token (V-05) dan hanya baris pemilik (filter uid).
let panggilanProfil = []
const fetchProfil = async (url, opsi = {}) => {
  panggilanProfil.push({ url, opsi })
  return { ok: true, status: 200, json: async () => [{ mata_uang: 'USD', mata_uang_ditetapkan: true }] }
}
assert.deepEqual(
  await auth.bacaProfilMataUang({ url: 'https://x.supabase.co/', anonKey: 'anon', token: 'tok', fetchFn: fetchProfil }),
  { mataUang: 'USD', ditetapkan: true })
assert.match(panggilanProfil[0].url, /\/rest\/v1\/profil\?select=mata_uang,mata_uang_ditetapkan$/)
await auth.tulisProfilMataUang({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok', uid: 'uid-a', mataUang: 'usd', fetchFn: fetchProfil,
})
assert.match(panggilanProfil[1].url, /\/rest\/v1\/profil\?user_id=eq\.uid-a$/)
assert.equal(panggilanProfil[1].opsi.method, 'PATCH')
assert.equal(JSON.parse(panggilanProfil[1].opsi.body).mata_uang, 'USD')
assert.equal(JSON.parse(panggilanProfil[1].opsi.body).mata_uang_ditetapkan, true)
await assert.rejects(
  () => auth.bacaProfilMataUang({ url: 'https://x.supabase.co', anonKey: 'anon', token: '', fetchFn: fetchProfil }),
  /PERLU_LOGIN/)
await assert.rejects(
  () => auth.tulisProfilMataUang({ url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok', uid: 'uid-a', mataUang: 'US', fetchFn: fetchProfil }),
  /mata uang/i)
// Server belum migrasi 0009 (kolom penanda 400): jatuh ke kolom lama saja.
let percobaan = 0
const fetchLama = async () => {
  percobaan++
  return percobaan === 1
    ? { ok: false, status: 400, json: async () => ({}) }
    : { ok: true, status: 200, json: async () => [{ mata_uang: 'SGD' }] }
}
assert.deepEqual(
  await auth.bacaProfilMataUang({ url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok', fetchFn: fetchLama }),
  { mataUang: 'SGD', ditetapkan: false })

// F-03: impor + buat profil lewat RPC, bukan insert langsung ke tabel.
const panggilanRpc = []
const fetchRpc = async (url, opsi) => {
  panggilanRpc.push([url, opsi])
  return { ok: true, status: 200, text: async () => '{"status":"ok"}', json: async () => ({ status: 'ok' }) }
}
const adaptorRpc = buatAdaptorSupabase({ url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok', fetchFn: fetchRpc })
await adaptorRpc.imporBaris('akun', [{ id: 'a1', nama: 'Dompet' }])
assert.match(panggilanRpc[0][0], /\/rest\/v1\/rpc\/impor_baris$/)
assert.deepEqual(JSON.parse(panggilanRpc[0][1].body), { p_tabel: 'akun', p_baris: [{ id: 'a1', nama: 'Dompet' }] })
await auth.pastikanProfil({ url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok', user: { id: 'uid-a', user_metadata: { full_name: 'A' } }, fetchFn: fetchRpc })
assert.match(panggilanRpc[1][0], /\/rest\/v1\/rpc\/pastikan_profil$/)
assert.deepEqual(JSON.parse(panggilanRpc[1][1].body), { p_nama: 'A' })

// F-14: copy login + privacy + README menyebut backend yang benar.
assert.match(teksKeamananBackend(true), /Supabase.*Row Level Security|Row Level Security.*Supabase/)
assert.match(teksKeamananBackend(false), /Firebase Security Rules/)
assert.match(authScreenSrc, /teksKeamananBackend/)
const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8')
assert.match(privacy, /Supabase/)
assert.match(privacy, /Row Level Security/)
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
assert.match(readme, /Supabase/)
assert.match(readme, /VITE_BACKEND=supabase/)


// F-09: logout global, sesi+verifier dibersihkan, tanpa token tidak ada
// request Authorization kosong yang terkirim.
const simpanLokal = new Map([['myduit:supabase-sesi', '{"access_token":"tok"}']])
const simpanSesiTab = new Map([['myduit:supabase-pkce-verifier', 'verifier']])
globalThis.localStorage = {
  getItem: (k) => simpanLokal.get(k) ?? null,
  setItem: (k, v) => simpanLokal.set(k, v),
  removeItem: (k) => simpanLokal.delete(k),
}
globalThis.sessionStorage = {
  getItem: (k) => simpanSesiTab.get(k) ?? null,
  setItem: (k, v) => simpanSesiTab.set(k, v),
  removeItem: (k) => simpanSesiTab.delete(k),
}
const panggilanLogout = []
await auth.logoutSupabase({
  url: 'https://x.supabase.co/', anonKey: 'anon', token: 'tok',
  fetchFn: async (url, opsi) => { panggilanLogout.push([url, opsi]); return { ok: true } },
})
assert.match(panggilanLogout[0][0], /\/auth\/v1\/logout\?scope=global$/)
assert.equal(panggilanLogout[0][1].headers.Authorization, 'Bearer tok')
assert.equal(simpanLokal.has('myduit:supabase-sesi'), false)
assert.equal(simpanSesiTab.has('myduit:supabase-pkce-verifier'), false)
await auth.logoutSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: '',
  fetchFn: async () => { throw new Error('tidak boleh fetch tanpa token') },
})
// Server gagal pun sesi lokal tetap dibersihkan (finally).
simpanLokal.set('myduit:supabase-sesi', '{"access_token":"tok"}')
await assert.rejects(() => auth.logoutSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async () => { throw new Error('jaringan putus') },
}), /jaringan putus/)
assert.equal(simpanLokal.has('myduit:supabase-sesi'), false)

// V-02/F-09: useAuth dan Shell sama-sama menukar ?code= PKCE saat callback.
// Kode auth sekali pakai: dua penukaran bersamaan = satu request saja,
// keduanya menerima sesi yang sama (bukan satu sukses, satu error).
simpanSesiTab.set('myduit:supabase-pkce-verifier', 'verifier-pkce')
let fetchPkce = 0
const fetchTukar = async () => {
  fetchPkce += 1
  await new Promise((r) => setTimeout(r, 5))
  return {
    ok: true, status: 200,
    json: async () => ({ access_token: 'tok-pkce', refresh_token: 'ref-pkce', expires_in: 3600, user: { id: 'uid-a' } }),
  }
}
const [sesiPkce1, sesiPkce2] = await Promise.all([
  auth.tukarKodePkce({ url: 'https://x.supabase.co', anonKey: 'anon', code: 'kode-sama', fetchFn: fetchTukar }),
  auth.tukarKodePkce({ url: 'https://x.supabase.co', anonKey: 'anon', code: 'kode-sama', fetchFn: fetchTukar }),
])
assert.equal(fetchPkce, 1)
assert.equal(sesiPkce1.access_token, 'tok-pkce')
assert.equal(sesiPkce2.access_token, 'tok-pkce')
assert.equal(simpanSesiTab.has('myduit:supabase-pkce-verifier'), false)

// F-09: IndexedDB per-UID dihapus saat logout HANYA bila tidak ada op
// pending/konflik; data belum sync tidak boleh hilang diam-diam.
let dihapus = []
const depsBersih = {
  daftarOp: async () => [], daftarKonflik: async () => [],
  hapusDbLokal: async (uid) => { dihapus.push(`lokal:${uid}`); return true },
  hapusDbOutbox: async (uid) => { dihapus.push(`outbox:${uid}`); return true },
}
assert.deepEqual(await bersihkanLokalSaatLogout('uid-a', depsBersih),
  { dihapus: true, pending: 0, konflik: 0 })
assert.deepEqual(dihapus, ['lokal:uid-a', 'outbox:uid-a'])
dihapus = []
assert.deepEqual(await bersihkanLokalSaatLogout('uid-a', {
  ...depsBersih, daftarOp: async () => [{ opId: '1' }],
}), { dihapus: false, pending: 1, konflik: 0, alasan: 'belum-sync' })
assert.deepEqual(dihapus, [])
assert.deepEqual(await bersihkanLokalSaatLogout('uid-a', {
  ...depsBersih, daftarKonflik: async () => [{ opId: '2' }],
}), { dihapus: false, pending: 0, konflik: 1, alasan: 'belum-sync' })
assert.deepEqual(await bersihkanLokalSaatLogout('uid-a', {
  ...depsBersih, daftarOp: async () => { throw new Error('idb rusak') },
}), { dihapus: false, pending: 0, konflik: 0, alasan: 'gagal-periksa' })
await assert.rejects(() => bersihkanLokalSaatLogout('', depsBersih), /PERLU_LOGIN/)
// Wiring: Shell + App (lupa PIN) memakai pembersih yang sama.
assert.match(shell, /bersihkanLokalSaatLogout/)
const appSrc = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
assert.match(appSrc, /bersihkanLokalSaatLogout/)

// Gerbang versi migrasi (F-01/F-04): sinkronisasi hanya jalan bila server
// membuktikan migrasi >= minimum + semua bukti katalog true.
const penandaLengkap = {
  versi: VERSI_MIGRASI_MINIMUM, guard_multi_tabel: true, status_utang_turunan: true,
  update_langsung_tertutup: true, rebuild_tanpa_bump_palsu: true,
  kunci_basis_mata_uang: true, grant_berbahaya_tertutup: true,
  fungsi_internal_tertutup: true, delete_langsung_tertutup: true, guard_kategori_terpakai: true, guard_baris_aktif: true, guard_transaksi_aktif: true, guard_pembayaran_aktif: true, guard_utang_tertaut: true, guard_total_utang: true, guard_op_racun: true, guard_hapus_khusus: true, guard_tautkan_impor: true, guard_op_racun_umum: true, guard_op_tidak_diizinkan: true, impor_ulang_rekening: true, impor_ulang_pindah: true, jam_bayar_cicilan: true, guard_saldo_tidak_minus: true, investasi_0043: true, investasi_0044: true, jam_pindah_0045: true, rincian_0046: true,
}
assert.equal(validasiPenandaMigrasi(penandaLengkap), penandaLengkap)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, versi: 3 }), /MIGRASI_BELUM_LENGKAP/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, grant_berbahaya_tertutup: false }),
  /MIGRASI_BELUM_LENGKAP.*grant_berbahaya_tertutup/)
assert.throws(() => validasiPenandaMigrasi(null), /MIGRASI_BELUM_LENGKAP/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, fungsi_internal_tertutup: false }),
  /MIGRASI_BELUM_LENGKAP.*fungsi_internal_tertutup/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, delete_langsung_tertutup: false }),
  /MIGRASI_BELUM_LENGKAP.*delete_langsung_tertutup/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_kategori_terpakai: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_kategori_terpakai/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_baris_aktif: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_baris_aktif/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_transaksi_aktif: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_transaksi_aktif/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_pembayaran_aktif: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_pembayaran_aktif/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_utang_tertaut: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_utang_tertaut/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_total_utang: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_total_utang/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_op_racun: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_op_racun/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_hapus_khusus: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_hapus_khusus/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_tautkan_impor: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_tautkan_impor/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_op_racun_umum: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_op_racun_umum/)
assert.throws(() => validasiPenandaMigrasi({ ...penandaLengkap, guard_op_tidak_diizinkan: false }),
  /MIGRASI_BELUM_LENGKAP.*guard_op_tidak_diizinkan/)
assert.throws(() => validasiPenandaMigrasi({ versi: '27' }), /MIGRASI_BELUM_LENGKAP/)
// Migrasi 0031: op umum bertabel/operasi tidak sah atau payload bukan
// objek JSON harus jadi tidak_valid tersimpan di sync_ops, bukan raise
// P0001 sebelum ledger yang tidak dikenal klien sebagai deterministik
// sehingga antrean outbox macet di belakangnya selamanya.
{
  const mig31 = readFileSync(new URL('../../supabase/migrations/202612090031_guard_op_tidak_diizinkan.sql', import.meta.url), 'utf8')
  assert.match(mig31, /guard_op_tidak_diizinkan_0031/)
  assert.match(mig31, /op_tidak_diizinkan/)
  assert.match(mig31, /jsonb_typeof/)
  assert.doesNotMatch(mig31, /raise exception 'op tidak diizinkan'/)
  assert.match(mig31, /'versi', 31/)
}
// Adaptor memanggil RPC penanda_migrasi dan memvalidasi hasilnya.
let pathPenanda = null
const adaptorPenanda = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async (u) => { pathPenanda = u; return { ok: true, text: async () => JSON.stringify(penandaLengkap) } },
})
assert.deepEqual(await adaptorPenanda.pastikanMigrasiLengkap(), penandaLengkap)
assert.match(pathPenanda, /\/rest\/v1\/rpc\/penanda_migrasi$/)
// sinkronSupabase berhenti SEBELUM push/pull bila gerbang gagal
// (outbox tidak disentuh; di Node IndexedDB tidak ada, jadi lolosnya
// gerbang akan meledak di sinkronOutbox — penolakan ini membuktikan urutan).
await assert.rejects(
  () => sinkronSupabase({ pastikanMigrasiLengkap: async () => { throw new Error('MIGRASI_BELUM_LENGKAP: uji') } }, 'uid-a'),
  /MIGRASI_BELUM_LENGKAP/,
)
assert.match(shell, /MIGRASI_BELUM_LENGKAP/)
// Adaptor tanpa gerbang sama sekali juga ditolak (fail-closed), bukan lolos push/pull.
await assert.rejects(() => sinkronSupabase({}, 'uid-a'), /pastikanMigrasiLengkap/)

// Paginasi: PostgREST memotong respons di 1000 baris bawaan. hitungBaris
// wajib memakai count=exact (Content-Range), bukan panjang array, supaya
// verifikasi impor >1000 transaksi tidak salah lapor kurang.
let opsiHitung = null
const adaptorHitung = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async (_u, opsi) => {
    opsiHitung = opsi
    return {
      ok: true, text: async () => '[{"id":"a"}]',
      headers: { get: (n) => (n.toLowerCase() === 'content-range' ? '0-0/2500' : null) },
    }
  },
})
assert.equal(await adaptorHitung.hitungBaris('transaksi'), 2500)
assert.equal(opsiHitung.headers.Prefer, 'count=exact')
assert.equal(opsiHitung.headers.Range, '0-0')
// Tabel di luar whitelist ditolak sebelum fetch (anti injeksi path).
await assert.rejects(() => adaptorHitung.hitungBaris('transaksi?select=*'), /tidak dikenal/)
// Tanpa Content-Range yang sah: gagal keras, bukan hitungan kurang diam-diam.
const adaptorHitungRusak = buatAdaptorSupabase({
  url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
  fetchFn: async () => ({ ok: true, text: async () => '[]', headers: { get: () => null } }),
})
await assert.rejects(() => adaptorHitungRusak.hitungBaris('akun'), /Content-Range/)

// Pull delta wajib menghabiskan semua halaman dalam satu sync, bukan
// berhenti di 1000 baris pertama lalu tampil seolah sudah sinkron.
{
  const halaman = [1000, 1000, 5]
  let panggil = 0
  const total = await tarikTabelPenuh({
    batas: 1000,
    tarikHalaman: async () => {
      const n = halaman[panggil++]
      return Array.from({ length: n }, (_, i) => ({ id: `id-${panggil}-${i}`, updated_at: `t${panggil}` }))
    },
    simpan: async (baris) => ({ kursorBaris: baris[baris.length - 1] || null }),
  })
  assert.equal(total, 2005)
  assert.equal(panggil, 3)
}
// Baris tertunda menahan kursor: loop berhenti, tidak mengulang halaman
// yang sama tanpa henti.
{
  let panggil = 0
  const total = await tarikTabelPenuh({
    batas: 2,
    tarikHalaman: async () => { panggil++; return [{ id: 'a', updated_at: 't1' }, { id: 'b', updated_at: 't1' }] },
    simpan: async () => ({ kursorBaris: null }),
  })
  assert.equal(total, 2)
  assert.equal(panggil, 1)
}

// Op racun sisi klien (F-06): galat PostgREST deterministik (payload
// ditolak server, mis. uuid/jumlah/tanggal tidak sah pada RPC bertipe)
// tidak boleh melempar keluar sinkronOutbox dan memacetkan antrean
// selamanya; op dipindah ke konflik manual. Galat auth/jaringan/5xx
// tetap retry (bukan keputusan user).
{
  const adaptor400 = buatAdaptorSupabase({
    url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
    fetchFn: async () => ({
      ok: false, status: 400,
      text: async () => JSON.stringify({ code: '22P02', message: 'invalid input syntax for type uuid' }),
    }),
  })
  const galat = await adaptor400.bayarUtang({ pembayaranId: 'bukan-uuid' }).catch((e) => e)
  assert.equal(galat.statusHttp, 400)
  assert.equal(galat.kodeSupabase, '22P02')
  // Pesan galat tidak boleh membawa teks mentah server: detail PostgREST
  // (FK/unik) memuat nilai baris dan pesan ini mengalir ke UI/log.
  // Status + kode terstruktur cukup untuk klasifikasi (OWASP ASVS).
  const adaptor409 = buatAdaptorSupabase({
    url: 'https://x.supabase.co', anonKey: 'anon', token: 'tok',
    fetchFn: async () => ({
      ok: false, status: 409,
      text: async () => JSON.stringify({
        code: '23505', message: 'duplicate key value violates unique constraint',
        details: 'Key (nama)=(RAHASIA-NILAI-BARIS) already exists.',
      }),
    }),
  })
  const galat409 = await adaptor409.bayarUtang({ pembayaranId: 'x' }).catch((e) => e)
  assert.equal(galat409.statusHttp, 409)
  assert.equal(galat409.kodeSupabase, '23505')
  assert.ok(!galat409.message.includes('RAHASIA-NILAI-BARIS'), galat409.message)
  assert.ok(!galat409.message.includes('duplicate key'), galat409.message)
  assert.equal(galatOpDeterministik(galat), true)
  // 42804 datatype_mismatch + 22004 null_value_not_allowed: payload op
  // bertipe salah (mis. jumlah objek/boolean dari outbox rusak) ditolak
  // PostgREST sebelum RPC jalan; retry payload sama tidak akan pernah
  // lolos, jadi harus konflik manual, bukan macetkan antrean.
  for (const kode of ['23514', '23502', '22007', '22008', '22003', '22001', '22023', '42804', '22004']) {
    assert.equal(galatOpDeterministik({ statusHttp: 400, kodeSupabase: kode }), true, kode)
  }
  // Sisa kelas 22 (data exception) sama deterministiknya untuk payload
  // yang sama: bagi-nol, karakter tak terwakili/tak tertranslasi, escape
  // dan regex tidak sah — retry tidak mengubah hasil.
  for (const kode of ['22012', '22021', '22025', '22P05', '2201B']) {
    assert.equal(galatOpDeterministik({ statusHttp: 400, kodeSupabase: kode }), true, kode)
  }
  // PostgREST memetakan foreign_key/unique violation ke HTTP 409, bukan
  // 400 (docs.postgrest.org references/errors): op bertipe yang menabrak
  // FK komposit lintas tenant / kunci unik harus jadi konflik manual,
  // bukan retry selamanya yang memacetkan antrean.
  for (const kode of ['23503', '23505', '23P01']) {
    assert.equal(galatOpDeterministik({ statusHttp: 409, kodeSupabase: kode }), true, kode)
  }
  for (const e of [
    { statusHttp: 401, kodeSupabase: 'PGRST301' },
    { statusHttp: 403, kodeSupabase: '42501' },
    { statusHttp: 404, kodeSupabase: 'PGRST202' },
    { statusHttp: 429, kodeSupabase: null },
    { statusHttp: 500, kodeSupabase: 'XX000' },
    { statusHttp: 400, kodeSupabase: 'PGRST204' },
    { statusHttp: 409, kodeSupabase: 'PGRST204' },
    { statusHttp: 409, kodeSupabase: null },
    // Serialisasi/deadlock sesaat: retry bisa lolos, bukan konflik manual.
    { statusHttp: 409, kodeSupabase: '40001' },
    { statusHttp: 409, kodeSupabase: '40P01' },
    new Error('jaringan putus'),
  ]) assert.equal(galatOpDeterministik(e), false, String(e.kodeSupabase || e.message))
}

// F-09 lanjutan: sesi hanya di-refresh saat mount, padahal access token
// ~1 jam dan sync bisa jalan jauh sesudahnya (kembali online). Helper
// pastikanSesiSegar wajib me-refresh token kedaluwarsa/mendekati
// kedaluwarsa sebelum sync, tanpa fetch bila token masih segar.
{
  const sekarang = 1_800_000_000_000
  let fetchSegar = 0
  const fetchOk = async () => {
    fetchSegar += 1
    return {
      ok: true,
      json: async () => ({
        access_token: 'tok-baru', refresh_token: 'ref-baru',
        expires_at: Math.floor(sekarang / 1000) + 3600, user: { id: 'uid-a' },
      }),
    }
  }
  // Token masih segar: tidak ada fetch, sesi sama dikembalikan.
  const segar = { access_token: 'tok', refresh_token: 'ref', expires_at: sekarang + 3_600_000 }
  assert.equal(await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sesi: segar, sekarang, fetchFn: fetchOk,
  }), segar)
  assert.equal(fetchSegar, 0)
  // Kedaluwarsa + refresh token: di-refresh dan hasil tersimpan lokal.
  const hasil = await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang, fetchFn: fetchOk,
    sesi: { access_token: 'tok-lama', refresh_token: 'ref', expires_at: sekarang - 1000 },
  })
  assert.equal(hasil.access_token, 'tok-baru')
  assert.equal(fetchSegar, 1)
  assert.match(simpanLokal.get('myduit:supabase-sesi'), /tok-baru/)
  // Mendekati kedaluwarsa (<60 dtk) juga di-refresh agar sync panjang
  // tidak putus 401 di tengah jalan.
  await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang, fetchFn: fetchOk,
    sesi: { access_token: 'tok', refresh_token: 'ref', expires_at: sekarang + 30_000 },
  })
  assert.equal(fetchSegar, 2)
  // Refresh gagal saat token SUDAH kedaluwarsa: sesi dibersihkan, null
  // (fail-closed, jangan sync pakai token mati).
  const fetchGagal = async () => ({ ok: false, status: 401, json: async () => ({}) })
  assert.equal(await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang, fetchFn: fetchGagal,
    sesi: { access_token: 'tok-lama', refresh_token: 'ref', expires_at: sekarang - 1000 },
  }), null)
  assert.equal(simpanLokal.has('myduit:supabase-sesi'), false)
  // Refresh gagal tapi token masih berlaku: sesi lama dipertahankan.
  const masihBerlaku = { access_token: 'tok', refresh_token: 'ref', expires_at: sekarang + 30_000 }
  assert.equal(await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang, fetchFn: fetchGagal, sesi: masihBerlaku,
  }), masihBerlaku)
  // Tanpa refresh token + kedaluwarsa: null, sesi dibersihkan, tanpa fetch.
  simpanLokal.set('myduit:supabase-sesi', '{"access_token":"tok-lama"}')
  assert.equal(await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang,
    fetchFn: async () => { throw new Error('tidak boleh fetch') },
    sesi: { access_token: 'tok-lama', expires_at: sekarang - 1000 },
  }), null)
  assert.equal(simpanLokal.has('myduit:supabase-sesi'), false)
  // Tanpa sesi: null tanpa fetch.
  assert.equal(await auth.pastikanSesiSegar({
    url: 'https://x.supabase.co', anonKey: 'anon', sekarang, sesi: null,
    fetchFn: async () => { throw new Error('tidak boleh fetch') },
  }), null)
  // Shell wajib memicu sync lagi saat kembali online (bukan hanya mount)
  // dan memakai sesi segar, dengan penjaga anti-sync-dobel.
  assert.match(shell, /pastikanSesiSegar/)
  assert.match(shell, /addEventListener\("online", on\)/)
  assert.match(shell, /sinkronSupabaseAktif/)
}

// Refresh bersamaan dengan refresh token yang sama (useAuth + Shell sync
// + BackupModal bisa jalan bareng) wajib single-flight: Supabase merotasi
// refresh token, pemakaian kedua token lama ditolak dan pemanggil yang
// gagal bisa menghapus sesi segar yang baru disimpan pemanggil lain.
{
  let fetchBersama = 0
  let bukaGerbang
  const gerbang = new Promise((resolve) => { bukaGerbang = resolve })
  const fetchLambat = async () => {
    fetchBersama += 1
    await gerbang
    return {
      ok: true,
      json: async () => ({ access_token: 'tok-bersama', refresh_token: 'ref-baru', expires_in: 3600 }),
    }
  }
  const argumen = {
    url: 'https://x.supabase.co', anonKey: 'anon', refreshToken: 'ref-sama', fetchFn: fetchLambat,
  }
  const p1 = auth.segarkanSesi(argumen)
  const p2 = auth.segarkanSesi(argumen)
  bukaGerbang()
  const [h1, h2] = await Promise.all([p1, p2])
  assert.equal(fetchBersama, 1, 'refresh token sama bersamaan hanya satu request')
  assert.equal(h1.access_token, 'tok-bersama')
  assert.equal(h2.access_token, 'tok-bersama')
  // Sesudah selesai, refresh berikutnya (token hasil rotasi) fetch lagi.
  await auth.segarkanSesi({ ...argumen, refreshToken: 'ref-baru' })
  assert.equal(fetchBersama, 2)
}

console.log('supabaseKeamanan.test: OK')

// F-09/V-02: callback OAuth gagal (consent ditolak / akun bukan test user
// saat consent masih Testing) kembali dengan ?error=... — harus jadi pesan
// login yang jelas, bukan diam-diam balik ke layar login. Deskripsi mentah
// dari URL tidak boleh dipantulkan ke UI (OWASP: reflected input).
assert.equal(typeof auth.bacaCallbackAuth, 'function')
assert.deepEqual(auth.bacaCallbackAuth('?code=abc', ''),
  { code: 'abc', error: null, pesan: '' })
assert.deepEqual(auth.bacaCallbackAuth('', ''),
  { code: null, error: null, pesan: '' })
const cbDitolak = auth.bacaCallbackAuth(
  '?error=access_denied&error_description=%3Cscript%3Ejahat%3C%2Fscript%3E', '')
assert.equal(cbDitolak.code, null)
assert.equal(cbDitolak.error, 'access_denied')
assert.match(cbDitolak.pesan, /ditolak|dibatalkan/i)
assert.doesNotMatch(cbDitolak.pesan, /script|jahat/i)
// Error juga bisa datang lewat hash; kode hanya diterima dari query (PKCE).
assert.equal(auth.bacaCallbackAuth('', '#error=server_error').error, 'server_error')
assert.equal(auth.bacaCallbackAuth('', '#code=abc').code, null)
// Nilai error aneh dinormalkan, tidak dipantulkan apa adanya.
const cbAneh = auth.bacaCallbackAuth('?error=' + encodeURIComponent('<b>x</b>'), '')
assert.equal(cbAneh.error, 'tidak_dikenal')
assert.doesNotMatch(cbAneh.pesan, /<b>/)
assert.equal(typeof auth.hapusVerifierPkce, 'function')
// Wiring: useAuth membersihkan URL+verifier dan kembali ke layar login
// (bukan layar setup buntu); AuthScreen menampilkan pesan awal sbg alert.
assert.match(useAuthSrc, /bacaCallbackAuth/)
assert.match(useAuthSrc, /hapusVerifierPkce/)
assert.match(authScreenSrc, /errorAwal/)
assert.match(authScreenSrc, /role="alert"/)

// Deploy cutover harus eksplisit Supabase: deploy biasa (deploy:hosting)
// membangun Firestore, jadi cutover tidak boleh mengandalkannya — script
// khusus wajib menyetel flag, menjalankan check (build di dalamnya ikut
// mode Supabase), baru deploy hosting proyek produksi.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
assert.match(pkg.scripts['deploy:cutover'] || '', /VITE_BACKEND=supabase npm run check/)
assert.match(pkg.scripts['deploy:cutover'] || '', /firebase deploy --only hosting --project myduit001/)
assert.doesNotMatch(pkg.scripts['deploy:hosting'], /VITE_BACKEND/)

// Build Supabase tidak boleh membundel SDK Firebase (~850 kB app+auth+
// firestore ikut terunduh walau backend Supabase): vite mengalihkannya ke
// stub lokal khusus mode Supabase. Stub wajib mengekspor SEMUA nama yang
// diimpor src dari firebase/* (impor baru tanpa stub = build pecah), dan
// Timestamp harus tetap berfungsi karena impor spreadsheet GAS memakainya
// juga di mode Supabase.
import { readdirSync } from 'node:fs'
const viteCfg = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8')
assert.match(viteCfg, /VITE_BACKEND.*supabase/)
assert.match(viteCfg, /firebase-stub-supabase/)
const stub = await import('./firebase-stub-supabase.js')
const namaFirebase = new Set()
const pindai = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`
    if (e.isDirectory()) pindai(p)
    else if (/\.(js|jsx)$/.test(e.name) && !e.name.endsWith('.test.mjs')) {
      const isi = readFileSync(p, 'utf8')
      for (const m of isi.matchAll(/import\s*\{([^}]+)\}\s*from\s*'firebase[^']*'/gs)) {
        for (const n of m[1].split(',')) {
          const nama = n.trim().split(/\s+as\s+/)[0].trim()
          if (nama) namaFirebase.add(nama)
        }
      }
    }
  }
}
pindai(new URL('..', import.meta.url).pathname.replace(/\/$/, ''))
for (const nama of namaFirebase) assert.ok(nama in stub, `stub Firebase kurang ekspor ${nama}`)
const ts = stub.Timestamp.fromDate(new Date('2026-12-09T15:00:00.000Z'))
assert.equal(ts.toDate().toISOString(), '2026-12-09T15:00:00.000Z')
assert.ok(stub.Timestamp.now() instanceof stub.Timestamp)
assert.throws(() => stub.collection(), /Supabase/)
