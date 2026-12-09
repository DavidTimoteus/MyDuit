// Baca transaksi Statistik dari baris lokal Supabase per-UID saat
// VITE_BACKEND=supabase (hasil pull + tulisan optimistis), pola sama dengan
// laporan.js. Mengembalikan null bila backend bukan Supabase supaya pemanggil
// memakai jalur Firestore yang lama; demo ditangani pemanggil.
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { barisKeTransaksi } from '../../lib/supabaseDb.js'

// Saring + urutkan baris mentah tabel transaksi seperti query Firestore lama:
// deleted=false, tanggal dalam [start, end] bila diberikan, terbaru dulu,
// dibatasi `batas` dokumen. Baris soft-delete (deleted_at/deleted) dibuang
// di sini juga sebagai pertahanan kedua selain daftarBarisLokal.
export function saringTransaksiStatistik(baris, { start = null, end = null, batas = null } = {}) {
  const hasil = (baris || [])
    .filter((r) => r && !r.deleted_at && !r.deleted)
    .map(barisKeTransaksi)
    .filter((t) => (!start || t.tanggal >= start) && (!end || t.tanggal <= end))
    .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal))
      || String(b.jam || '').localeCompare(String(a.jam || '')))
  return batas ? hasil.slice(0, batas) : hasil
}

export async function ambilTransaksiStatistik(uid, opsi = {}, deps = {}) {
  if (!deps.daftar && !konfigurasiSupabase().aktif) return null
  const daftar = deps.daftar || ((tabel) => daftarBarisLokal(tabel, uid))
  return saringTransaksiStatistik(await daftar('transaksi'), opsi)
}
