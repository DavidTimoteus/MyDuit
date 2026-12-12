// Uji platform Supabase NYATA (audit F-04): PostgREST produksi, bukan PGlite.
//
// Yang dibuktikan di sini:
// 1. Anon (publishable/anon key saja, tanpa JWT user) DITOLAK membaca tabel
//    data dan menjalankan RPC tulis/baca — OWASP: least privilege, RLS.
// 2. Penanda tiap migrasi 0004-0011 benar-benar ada di server (RPC/kolom/
//    tabel), jadi status apply tidak lagi ditebak dari laporan.
//
// Aman dijalankan ke produksi: semua panggilan anon harus ditolak sebelum
// menyentuh data; hapus_semua_data dipanggil dengan konfirmasi SALAH dan
// impor_baris dengan array kosong. Tidak ada baris dibuat/diubah/dihapus.
//
// Pakai: npm run test:platform   (baca VITE_SUPABASE_URL/ANON_KEY dari
// .env.local atau environment; kunci tidak pernah dicetak)
// Opsional: SUPABASE_TEST_JWT=<jwt user uji> untuk membuktikan JWT nyata
// bisa tarik_perubahan (baca saja), plus SUPABASE_TEST_JWT_2=<jwt akun
// kedua> untuk membuktikan RLS dua user (tiap token hanya melihat baris
// user_id miliknya). Tanpa itu bagian JWT dilewati dan dilaporkan
// sebagai belum terbukti, bukan lulus diam-diam.
//
// 4. Provider Google OAuth Supabase Auth benar-benar aktif (V-02): klien
//    hanya login lewat Google PKCE, jadi google=false = cutover mustahil
//    walau semua migrasi terpasang. Dicek dari /auth/v1/settings publik.
//
// Exit 1 bila anon berhasil di mana pun, penanda migrasi hilang, ATAU
// Google OAuth belum aktif.

import { readFileSync, existsSync } from 'node:fs'

function bacaEnv() {
  const env = { ...process.env }
  if (existsSync('.env.local')) {
    for (const baris of readFileSync('.env.local', 'utf8').split('\n')) {
      const m = baris.match(/^([A-Z_]+)=(.*)$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].trim()
    }
  }
  return env
}

const env = bacaEnv()
const base = (env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const anonKey = env.VITE_SUPABASE_ANON_KEY || ''
if (!base || !anonKey) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY kosong — uji platform tidak bisa jalan.')
  process.exit(2)
}

let gagal = 0
const catat = (ok, pesan) => {
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${pesan}`)
  if (!ok) gagal++
}

async function panggil(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token || anonKey}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const teks = await res.text()
  let json = null
  try { json = JSON.parse(teks) } catch { /* bukan JSON */ }
  return { status: res.status, kode: json?.code || '', json }
}

// 1) Anon tidak boleh membaca tabel data apa pun.
for (const tabel of ['profil', 'akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget', 'mutasi_log', 'sync_ops', 'ringkasan_bulanan']) {
  const r = await panggil(`/rest/v1/${tabel}?select=*&limit=1`)
  catat(r.status === 401 || r.status === 403 || r.status === 404,
    `anon select ${tabel} ditolak (HTTP ${r.status}${r.kode ? ' ' + r.kode : ''})`)
}

// 2) Penanda migrasi: RPC ada = anon ditolak 401/403 (42501);
//    RPC hilang = 404 PGRST202. Kolom ada = 401; hilang = 400 42703.
const NOL = '00000000-0000-0000-0000-000000000000'
const penandaRpc = [
  ['0004', 'terapkan_op', { p_op_id: NOL, p_tabel: 'akun', p_operasi: 'insert', p_id: NOL, p_base_version: 0, p_payload: {}, p_device_id: null }],
  ['0004', 'tarik_perubahan', { p_tabel: 'akun', p_sejak: null, p_id_terakhir: null, p_batas: 1 }],
  ['0005', 'koreksi_saldo', { p_op_id: NOL, p_akun_id: NOL, p_saldo_baru: 0, p_nama: null, p_tipe: null, p_base_version: null, p_device_id: null }],
  ['0005', 'hapus_pindah_saldo', { p_op_id: NOL, p_transaksi_id: NOL, p_base_version: null, p_device_id: null }],
  ['0005', 'hapus_pembayaran_utang', { p_op_id: NOL, p_transaksi_id: NOL, p_base_version: null, p_device_id: null }],
  ['0008', 'hapus_semua_data', { p_konfirmasi: 'BUKAN-KONFIRMASI' }],
  ['0010', 'impor_baris', { p_tabel: 'akun', p_baris: [] }],
  ['0010', 'pastikan_profil', { p_nama: '' }],
  ['0011', 'rebuild_saldo_cache', {}],
  // 0012/0013 tidak menambah RPC/kolom; 0014 penanda_migrasi memeriksa
  // katalog guard 0012 + trigger/constraint 0013 (dibuktikan via JWT).
  ['0014', 'penanda_migrasi', {}],
  ['0015', 'tautkan_pembayaran_impor', { p_transaksi_id: NOL, p_pembayaran_id: NOL }],
  // 0034: purge hanya untuk authenticated; anon ditolak membuktikan RPC
  // terpasang tanpa menjalankan purge apa pun.
  ['0034', 'purge_soft_delete', { p_hari: 90 }],
  // 0037: batch op outbox; anon ditolak membuktikan RPC terpasang.
  ['0037', 'terapkan_ops_batch', { p_ops: [] }],
]
for (const [migrasi, fn, body] of penandaRpc) {
  const r = await panggil(`/rest/v1/rpc/${fn}`, { method: 'POST', body })
  if (r.status === 401 || r.status === 403) {
    catat(true, `migrasi ${migrasi}: rpc ${fn} ada, anon ditolak (HTTP ${r.status})`)
  } else if (r.status === 404) {
    catat(false, `migrasi ${migrasi}: rpc ${fn} BELUM ada di server (HTTP 404 ${r.kode})`)
  } else {
    catat(false, `migrasi ${migrasi}: rpc ${fn} anon TIDAK ditolak (HTTP ${r.status}) — bahaya`)
  }
}

const penandaKolom = [
  ['0006', 'transaksi', 'ref_struk'],
  ['0009', 'profil', 'mata_uang_ditetapkan'],
  ['0011', 'akun', 'saldo_awal'],
  // 0035: kolom jam pembayaran; guard saldo 0036 tidak menambah
  // RPC/kolom, dibuktikan penanda_migrasi via JWT di bawah.
  ['0035', 'pembayaran_utang', 'jam'],
]
for (const [migrasi, tabel, kolom] of penandaKolom) {
  const r = await panggil(`/rest/v1/${tabel}?select=${kolom}&limit=1`)
  if (r.status === 401 || r.status === 403) {
    catat(true, `migrasi ${migrasi}: kolom ${tabel}.${kolom} ada, anon ditolak`)
  } else {
    catat(false, `migrasi ${migrasi}: kolom ${tabel}.${kolom} BELUM ada (HTTP ${r.status} ${r.kode})`)
  }
}

// 0007: tabel mutasi_log ada = anon ditolak; hilang = 404 PGRST205.
{
  const r = await panggil('/rest/v1/mutasi_log?select=id&limit=1')
  catat(r.status === 401 || r.status === 403,
    `migrasi 0007: tabel mutasi_log ${r.status === 404 ? 'BELUM ada di server' : 'ada, anon ditolak'} (HTTP ${r.status} ${r.kode})`)
}

// 0034: tabel audit_keamanan ada = anon ditolak; hilang = 404 PGRST205.
{
  const r = await panggil('/rest/v1/audit_keamanan?select=id&limit=1')
  catat(r.status === 401 || r.status === 403,
    `migrasi 0034: tabel audit_keamanan ${r.status === 404 ? 'BELUM ada di server' : 'ada, anon ditolak'} (HTTP ${r.status} ${r.kode})`)
}

// 2b) F-03: anon ditolak TULIS LANGSUNG (insert/update/delete) di tabel
// data produksi — bukan hanya select/RPC. Update/delete difilter id NOL
// dan insert body kosong, jadi kalaupun grant bocor tidak ada baris nyata
// tersentuh; yang dituntut penolakan grant/RLS (401/403), bukan galat
// constraint (400) yang ambigu.
for (const tabel of ['akun', 'kategori', 'transaksi', 'utang', 'pembayaran_utang', 'budget', 'profil']) {
  const kunci = tabel === 'profil' ? 'user_id' : 'id' // PK profil = user_id
  for (const [aksi, method, path, body] of [
    ['insert', 'POST', `/rest/v1/${tabel}`, {}],
    ['update', 'PATCH', `/rest/v1/${tabel}?${kunci}=eq.${NOL}`, {}],
    ['delete', 'DELETE', `/rest/v1/${tabel}?${kunci}=eq.${NOL}`, undefined],
  ]) {
    const r = await panggil(path, { method, body })
    catat(r.status === 401 || r.status === 403,
      `F-03 anon ${aksi} langsung ${tabel} ditolak grant/RLS (HTTP ${r.status}${r.kode ? ' ' + r.kode : ''})`)
  }
}

// 2c) JWT PALSU ditolak (OWASP auth: tanda tangan wajib diverifikasi
// platform, bukan hanya bentuk token). Token dibentuk lokal dengan
// signature sampah dan sub UUID nol; tidak ada data tersentuh karena
// penolakan harus terjadi sebelum RPC/select jalan.
{
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwtPalsu = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: NOL, role: 'authenticated', aud: 'authenticated', exp: 4102444800 })}.signature-palsu`
  const r = await panggil('/rest/v1/rpc/tarik_perubahan', {
    method: 'POST', token: jwtPalsu,
    body: { p_tabel: 'akun', p_sejak: null, p_id_terakhir: null, p_batas: 1 },
  })
  catat(r.status === 401 || r.status === 403,
    `JWT palsu: tarik_perubahan ditolak (HTTP ${r.status}${r.kode ? ' ' + r.kode : ''})`)
  const s = await panggil('/rest/v1/akun?select=id&limit=1', { token: jwtPalsu })
  catat(s.status === 401 || s.status === 403,
    `JWT palsu: select akun ditolak (HTTP ${s.status}${s.kode ? ' ' + s.kode : ''})`)
}

// 3) JWT user nyata (opsional, baca saja).
if (env.SUPABASE_TEST_JWT) {
  const r = await panggil('/rest/v1/rpc/tarik_perubahan', {
    method: 'POST',
    token: env.SUPABASE_TEST_JWT,
    body: { p_tabel: 'akun', p_sejak: null, p_id_terakhir: null, p_batas: 1 },
  })
  catat(r.status === 200, `JWT user nyata: tarik_perubahan HTTP ${r.status} (auth.uid() platform)`)
  const p = await panggil('/rest/v1/rpc/penanda_migrasi', { method: 'POST', token: env.SUPABASE_TEST_JWT, body: {} })
  catat(p.status === 200 && p.json?.versi >= 42 && p.json?.penanda_bukti_0042 === true && p.json?.tgl_diberikan_0041 === true && p.json?.konfirmasi_hapus_0040 === true && p.json?.batch_ops_0037 === true && p.json?.hapus_khusus_tuntas_0038 === true && p.json?.jam_bayar_cicilan === true && p.json?.guard_saldo_tidak_minus === true && p.json?.guard_multi_tabel === true && p.json?.status_utang_turunan === true && p.json?.update_langsung_tertutup === true && p.json?.rebuild_tanpa_bump_palsu === true && p.json?.kunci_basis_mata_uang === true && p.json?.grant_berbahaya_tertutup === true && p.json?.fungsi_internal_tertutup === true && p.json?.delete_langsung_tertutup === true && p.json?.guard_kategori_terpakai === true && p.json?.guard_baris_aktif === true && p.json?.guard_transaksi_aktif === true && p.json?.guard_pembayaran_aktif === true && p.json?.guard_utang_tertaut === true && p.json?.guard_total_utang === true && p.json?.guard_op_racun === true && p.json?.guard_hapus_khusus === true && p.json?.guard_tautkan_impor === true && p.json?.guard_op_racun_umum === true && p.json?.guard_op_tidak_diizinkan === true && p.json?.impor_ulang_rekening === true && p.json?.impor_ulang_pindah === true,
    `JWT user nyata: penanda_migrasi 0012/0013/0015/0016/0017/0018/0019/0020/0021/0022/0023/0024/0025/0026/0027/0028/0029/0030/0031/0032/0033/0035/0036/0037/0038/0039/0040/0041/0042 terbukti (HTTP ${p.status})`)
} else {
  console.log('LEWAT JWT user nyata: SUPABASE_TEST_JWT tidak diisi — belum terbukti.')
}

// 3b) RLS dua JWT user nyata (opsional, baca saja): SUPABASE_TEST_JWT +
// SUPABASE_TEST_JWT_2 dari dua akun berbeda. Select langsung hanya
// mengambil kolom user_id (isi data tidak dicetak, hanya jumlah baris);
// lulus bila tiap baris yang terlihat milik pemilik token itu sendiri.
// Sub dibaca dari payload hanya untuk pembanding — keaslian token tetap
// diverifikasi server, token palsu sudah dibuktikan ditolak di 2c.
{
  const subDari = (jwt) => {
    try {
      const sub = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
      return /^[0-9a-f-]{36}$/i.test(sub || '') ? sub : null
    } catch { return null }
  }
  const pasangan = [
    ['pertama', env.SUPABASE_TEST_JWT],
    ['kedua', env.SUPABASE_TEST_JWT_2],
  ].map(([label, jwt]) => ({ label, jwt, sub: jwt ? subDari(jwt) : null }))
  if (pasangan.every((u) => u.jwt && u.sub) && pasangan[0].sub !== pasangan[1].sub) {
    for (const u of pasangan) {
      for (const tabel of ['profil', 'akun', 'kategori', 'utang', 'transaksi', 'pembayaran_utang', 'budget', 'mutasi_log']) {
        const r = await panggil(`/rest/v1/${tabel}?select=user_id&limit=1000`, { token: u.jwt })
        const baris = Array.isArray(r.json) ? r.json : null
        catat(r.status === 200 && baris !== null && baris.every((b) => b.user_id === u.sub),
          `RLS dua JWT: user ${u.label} select ${tabel} hanya baris sendiri (${baris?.length ?? '?'} baris, HTTP ${r.status})`)
      }
    }
  } else {
    console.log('LEWAT RLS dua JWT: isi SUPABASE_TEST_JWT + SUPABASE_TEST_JWT_2 (dua akun berbeda) — belum terbukti.')
  }
}

// 4) Google OAuth aktif? Settings publik, tanpa login, tidak menulis data.
{
  const r = await fetch(`${base}/auth/v1/settings`, { headers: { apikey: anonKey } })
  let google = false
  try { google = (await r.json())?.external?.google === true } catch { /* bukan JSON */ }
  catat(r.status === 200 && google,
    `auth: provider Google OAuth ${google ? 'aktif' : 'BELUM aktif'} (HTTP ${r.status}) — aktifkan di dashboard Supabase Auth > Providers > Google`)
}

console.log(gagal === 0
  ? '\nUji platform lulus: anon ditolak di semua jalur, semua penanda migrasi ada, Google OAuth aktif.'
  : `\nUji platform GAGAL ${gagal} cek — lihat baris GAGAL di atas.`)
process.exit(gagal === 0 ? 0 : 1)
