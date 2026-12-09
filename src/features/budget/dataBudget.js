// Baca transaksi bulanan Budget dari baris lokal Supabase per-UID saat
// VITE_BACKEND=supabase (hasil pull + tulisan optimistis), pola sama dengan
// Statistik/Laporan. Mengembalikan null bila backend bukan Supabase supaya
// pemanggil memakai jalur Firestore yang lama; demo ditangani pemanggil.
import { ambilTransaksiStatistik } from '../statistik/dataStatistik.js'

export function ambilTransaksiBudgetBulan(uid, { start, end, batas } = {}, deps = {}) {
  return ambilTransaksiStatistik(uid, { start, end, batas }, deps)
}
