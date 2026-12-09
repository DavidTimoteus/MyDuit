// Hapus total data Supabase milik pengguna yang sedang login.
// Server (RPC hapus_semua_data, migrasi 0008) menghapus hanya baris
// auth.uid() sesudah konfirmasi persis "HAPUS SEMUA"; akun login dan
// profil tetap ada. Data lokal per-UID (IndexedDB baris + outbox) baru
// dibersihkan sesudah server sukses, supaya kegagalan server tidak
// menghilangkan satu-satunya salinan lokal.
import { buatAdaptorSupabase, konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { bacaSesi } from '../../lib/supabaseAuth.js'
import { hapusDbLokal, umumkanDataLokalBerubah } from '../../lib/supabaseSync.js'
import { hapusDbOutbox } from '../../lib/outbox.js'

export const KONFIRMASI_HAPUS = 'HAPUS SEMUA'

function adaptorBawaan() {
  const { aktif, url, anonKey } = konfigurasiSupabase()
  if (!aktif) throw new Error('Backend Supabase tidak aktif.')
  const sesi = bacaSesi()
  if (!sesi?.access_token) throw new Error('PERLU_LOGIN: sesi Supabase kosong')
  return buatAdaptorSupabase({ url, anonKey, token: sesi.access_token })
}

export async function hapusSemuaDataSupabase(uid, konfirmasi, deps = {}) {
  if (!uid || !String(uid).trim()) throw new Error('uid wajib untuk hapus total Supabase')
  if (String(konfirmasi || '').trim().toUpperCase() !== KONFIRMASI_HAPUS) {
    throw new Error(`Ketik ${KONFIRMASI_HAPUS} untuk mengonfirmasi penghapusan.`)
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
