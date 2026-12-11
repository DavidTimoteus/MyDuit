// Hapus total data Supabase milik pengguna yang sedang login.
// Server (RPC hapus_semua_data, migrasi 0008) menghapus hanya baris
// auth.uid() sesudah konfirmasi persis frasa baku di bawah; akun login dan
// profil tetap ada. Data lokal per-UID (IndexedDB baris + outbox) baru
// dibersihkan sesudah server sukses, supaya kegagalan server tidak
// menghilangkan satu-satunya salinan lokal.
import { buatAdaptorSupabase, konfigurasiSupabase, validasiUrlSupabase } from '../../lib/supabaseAdapter.js'
import { bacaSesi, hapusSesi, uidDariSesi } from '../../lib/supabaseAuth.js'
import { hapusDbLokal, umumkanDataLokalBerubah } from '../../lib/supabaseSync.js'
import { hapusDbOutbox } from '../../lib/outbox.js'
import { t as tr } from '../../lib/i18n.js'

// Satu frasa baku untuk kedua bahasa UI, pola standar industri
// ketik-aksi-persis (GitHub/Google): aksi+objeknya jelas, bukan
// sekadar "ya, saya yakin" (migrasi 0040; server masih
// menerima frasa lama 'HAPUS SEMUA' selama transisi cache PWA lama,
// klien baru hanya menampilkan/mengirim frasa ini). Perilaku ketik
// sama seperti lama: spasi tepi dipangkas dan huruf dilipat besar di
// klien, isi tengah (termasuk spasi tunggal) harus persis;
// server sendiri membandingkan persis tanpa pelonggaran.
export const KONFIRMASI_HAPUS = 'DELETE ALL DATA'
export const konfirmasiHapusCocok = (teks) =>
  String(teks || '').trim().toUpperCase() === KONFIRMASI_HAPUS

function adaptorBawaan() {
  const { aktif, url, anonKey } = konfigurasiSupabase()
  if (!aktif) throw new Error(tr('err_backend_supabase_tidak_aktif'))
  const sesi = bacaSesi()
  if (!sesi?.access_token) throw new Error(tr('err_perlu_login_sesi_kosong'))
  return buatAdaptorSupabase({ url, anonKey, token: sesi.access_token })
}

export async function hapusSemuaDataSupabase(uid, konfirmasi, deps = {}) {
  if (!uid || !String(uid).trim()) throw new Error('uid wajib untuk hapus total Supabase')
  if (!konfirmasiHapusCocok(konfirmasi)) {
    throw new Error(tr('err_ketik_konfirmasi_hapus', { kata: KONFIRMASI_HAPUS }))
  }
  const adaptor = deps.adaptor || adaptorBawaan()
  // Gerbang migrasi sebelum penghapusan destruktif: server bermigrasi
  // separuh tidak boleh menjalankan hapus total; lokal pun tidak disentuh.
  if (typeof adaptor.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Hapus Supabase diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  const hasil = await adaptor.hapusSemuaData(KONFIRMASI_HAPUS)
  await (deps.hapusDbLokal || hapusDbLokal)(uid)
  await (deps.hapusDbOutbox || hapusDbOutbox)(uid)
  ;(deps.umumkan || umumkanDataLokalBerubah)()
  return { deleted: Number(hasil?.total || 0), perTabel: hasil?.per_tabel || {} }
}

// Hapus akun login lewat Edge Function: klien hanya mengirim JWT pemilik
// + anon key publik; service_role tetap di server. Function memverifikasi
// JWT, menghapus data pemilik, audit, lalu user auth. Lokal+sesi baru
// dibersihkan sesudah server membuktikan sukses.
export async function hapusAkunSupabase(uid, konfirmasi, deps = {}) {
  if (!uid || !String(uid).trim()) throw new Error('uid wajib untuk hapus akun Supabase')
  if (!konfirmasiHapusCocok(konfirmasi)) {
    throw new Error(tr('err_ketik_konfirmasi_hapus', { kata: KONFIRMASI_HAPUS }))
  }
  const konfigurasi = deps.konfigurasi || konfigurasiSupabase()
  if (!konfigurasi.aktif) throw new Error(tr('err_backend_supabase_tidak_aktif'))
  const sesi = deps.sesi || bacaSesi()
  if (!sesi?.access_token || uidDariSesi(sesi) !== uid) {
    throw new Error(tr('err_perlu_login_sesi_beda_akun'))
  }
  const adaptor = deps.adaptor || buatAdaptorSupabase({
    url: konfigurasi.url, anonKey: konfigurasi.anonKey, token: sesi.access_token,
  })
  if (typeof adaptor.pastikanMigrasiLengkap !== 'function') {
    throw new Error('Hapus akun diblokir: adaptor tanpa pastikanMigrasiLengkap (gerbang migrasi)')
  }
  await adaptor.pastikanMigrasiLengkap()
  const fetchFn = deps.fetchFn || fetch
  const res = await fetchFn(`${validasiUrlSupabase(konfigurasi.url)}/functions/v1/hapus-akun`, {
    method: 'POST',
    headers: {
      apikey: konfigurasi.anonKey,
      Authorization: `Bearer ${sesi.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ konfirmasi: 'HAPUS AKUN' }),
  })
  let hasil = null
  try { hasil = await res.json() } catch { hasil = null }
  if (!res.ok || hasil?.status !== 'ok') {
    throw new Error(tr('err_hapus_akun_gagal', { status: res.status }))
  }
  await (deps.hapusDbLokal || hapusDbLokal)(uid)
  await (deps.hapusDbOutbox || hapusDbOutbox)(uid)
  ;(deps.hapusSesi || hapusSesi)()
  ;(deps.umumkan || umumkanDataLokalBerubah)()
  return { deleted: 0, accountDeleted: true }
}
