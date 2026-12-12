// Tes turunan keadaan indikator status sync — murni, tanpa DOM/jaringan.
import { alasanGagalSync, turunkanStatusSync } from './statusSync.js'
import { KAMUS } from './i18n.js'

let lulus = 0
let gagal = 0
const cek = (nama, dapat, harap) => {
  const ok = JSON.stringify(dapat) === JSON.stringify(harap)
  if (ok) lulus++
  else {
    gagal++
    console.error(`GAGAL: ${nama}\n  dapat: ${JSON.stringify(dapat)}\n  harap: ${JSON.stringify(harap)}`)
  }
}
const keadaan = (masukan) => turunkanStatusSync(masukan).keadaan

cek('bersih terbukti kosong = tersinkron', keadaan({ pending: 0 }), 'tersinkron')
cek('belum terbaca bukan tersinkron', keadaan({}), 'memeriksa')
cek('pending online = menunggu, bukan menyinkronkan', keadaan({ pending: 3 }), 'menunggu')
cek('sync jalan = menyinkronkan walau pending', keadaan({ pending: 3, berjalan: true }), 'menyinkronkan')
cek('offline ada pending = offline-menunggu', keadaan({ pending: 2, online: false }), 'offline-menunggu')
cek('offline bersih = offline, bukan tersinkron', keadaan({ pending: 0, online: false }), 'offline')
cek('gagal ada pending = gagal', keadaan({ pending: 1, gagal: true }), 'gagal')
cek('gagal tanpa pending tetap gagal (tarik gagal)', keadaan({ pending: 0, gagal: true }), 'gagal')
cek('gagal periksa antrean = gagal, bukan tersinkron', keadaan({ pending: 0, gagalPeriksa: true }), 'gagal')
cek('konflik menang atas menunggu', keadaan({ pending: 5, konflik: 1 }), 'konflik')
cek('konflik menang atas offline dan gagal', keadaan({ pending: 5, konflik: 2, online: false, gagal: true }), 'konflik')
cek('demo tidak mengklaim sync', keadaan({ pending: 0, demo: true }), 'demo')
cek('angka dijepit dan diteruskan', turunkanStatusSync({ pending: 2.9, konflik: -1 }),
  { keadaan: 'menunggu', pending: 2, konflik: 0, alasanGagal: null })
cek('pending NaN dijepit 0 sesudah terbaca', keadaan({ pending: NaN }), 'tersinkron')

// Alasan gagal: sebab sebenarnya, bukan tuduhan jaringan untuk semua
// galat (keluhan Boss 12 Des 2026: gagal padahal jaringan lancar).
const galat = (statusHttp, kodeSupabase, message = 'Supabase') =>
  Object.assign(new Error(message), { statusHttp, kodeSupabase })
cek('fetch putus tanpa status = jaringan', alasanGagalSync(new TypeError('Failed to fetch')), 'jaringan')
cek('offline tanpa status = jaringan', alasanGagalSync(new Error('x'), { online: false }), 'jaringan')
cek('401 token mati = login', alasanGagalSync(galat(401, 'PGRST301')), 'login')
cek('403 RLS = login', alasanGagalSync(galat(403, '42501')), 'login')
cek('gerbang migrasi = migrasi', alasanGagalSync(new Error('MIGRASI_BELUM_LENGKAP: versi 30')), 'migrasi')
cek('429 = server sibuk', alasanGagalSync(galat(429, null)), 'server')
cek('500 = server', alasanGagalSync(galat(500, 'XX000')), 'server')
cek('404 fungsi belum terpasang = server, bukan jaringan', alasanGagalSync(galat(404, 'PGRST202')), 'server')
cek('409 FK ditolak = ditolak', alasanGagalSync(galat(409, '23503')), 'ditolak')
cek('400 payload ditolak = ditolak', alasanGagalSync(galat(400, '23514')), 'ditolak')
cek('galat asing tidak dituduh jaringan', alasanGagalSync(new Error('aneh')), 'tidak-diketahui')
cek('alasan diteruskan saat gagal',
  turunkanStatusSync({ pending: 1, gagal: true, alasanGagal: 'login' }).alasanGagal, 'login')
cek('gagal tanpa alasan = tidak-diketahui',
  turunkanStatusSync({ pending: 1, gagal: true }).alasanGagal, 'tidak-diketahui')
cek('gagal periksa antrean alasannya periksa',
  turunkanStatusSync({ pending: 0, gagalPeriksa: true }).alasanGagal, 'periksa')
cek('keadaan sehat tidak membawa sisa alasan',
  turunkanStatusSync({ pending: 0, alasanGagal: 'login' }).alasanGagal, null)

// Paritas kamus: setiap kunci status yang dipakai komponen ada di ID dan EN
// (kunci dinamis lolos pemeriksa statis i18nKunci, jadi dijaga di sini).
const KUNCI = [
  'status_sync_tersinkron', 'status_sync_menyinkronkan', 'status_sync_menunggu',
  'status_sync_offline_menunggu', 'status_sync_offline', 'status_sync_gagal',
  'status_sync_konflik', 'status_sync_memeriksa', 'status_sync_demo',
  'status_sync_detail_tersinkron', 'status_sync_detail_menyinkronkan',
  'status_sync_detail_menunggu', 'status_sync_detail_offline_menunggu',
  'status_sync_detail_offline', 'status_sync_detail_gagal',
  'status_sync_detail_konflik', 'status_sync_detail_memeriksa',
  'status_sync_detail_demo', 'status_sync_menunggu_n', 'status_sync_konflik_n',
  'status_sync_terakhir', 'status_sync_belum_pernah', 'status_sync_coba_lagi',
  'status_sync_tinjau_konflik', 'status_sync_buka_detail',
  'status_sync_detail_gagal_jaringan', 'status_sync_detail_gagal_login',
  'status_sync_detail_gagal_migrasi', 'status_sync_detail_gagal_server',
  'status_sync_detail_gagal_ditolak', 'status_sync_detail_gagal_periksa',
  'status_sync_detail_gagal_tidak_diketahui',
  'rasio_tabungan_konteks', 'rasio_tabungan_negatif',
  'rasio_tabungan_tanpa_pemasukan',
]
for (const kunci of KUNCI) {
  cek(`kamus id ${kunci}`, typeof KAMUS.id[kunci], 'string')
  cek(`kamus en ${kunci}`, typeof KAMUS.en[kunci], 'string')
}

console.log(`statusSync: ${lulus} lulus, ${gagal} gagal`)
if (gagal) process.exit(1)
