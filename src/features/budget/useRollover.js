import { useEffect, useState } from 'react'
import { collection, limit as fbLimit, orderBy, query, where } from 'firebase/firestore'
import { getFirebase } from '../../lib/firebase.js'
import { IS_DEMO_UID, MOCK_BUDGET, MOCK_TRANSAKSI } from '../../lib/mockData.js'
import { BATAS_DOKUMEN_QUERY, ambilDocsCacheDulu } from '../../lib/db.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKeBudget } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { ambilTransaksiBudgetBulan } from './dataBudget.js'
import { bulanAwalRantai, hitungRolloverMasuk } from './anggaranZero.js'

// Rollover masuk ke bulan (bulan, tahun) per kategori, diturunkan dari
// data yang sudah ada — tidak menulis apa pun. Anggaran semua bulan
// dimuat (koleksinya kecil), lalu transaksi hanya untuk rentang rantai
// yang benar-benar dibutuhkan; tanpa anggaran bulan lalu yang berurutan,
// transaksi riwayat tidak dimuat sama sekali.
// Mengembalikan { perKategori, gagal }. Gagal muat TIDAK diam-diam jadi
// rollover 0 (audit 12 Des 2026): gagal=true supaya pemanggil menampilkan
// peringatan bahwa angka rollover/anggaran bisa belum lengkap.
export function useRolloverMasuk(uid, bulan, tahun) {
  const [perKategori, setPerKategori] = useState({})
  const [gagal, setGagal] = useState(false)

  useEffect(() => {
    if (!uid) {
      setPerKategori({})
      setGagal(false)
      return
    }
    let hidup = true

    async function muat() {
      try {
        let budgets
        let ambilTransaksi
        if (IS_DEMO_UID(uid)) {
          budgets = MOCK_BUDGET
          ambilTransaksi = async (start, end) =>
            MOCK_TRANSAKSI.filter((t) => !t.deleted && t.tanggal >= start && t.tanggal <= end)
        } else if (konfigurasiSupabase().aktif) {
          budgets = (await daftarBarisLokal('budget', uid)).map(barisKeBudget)
          // Baris lokal sudah terunduh semua: tanpa batas agar rantai
          // 12 bulan tidak terpotong diam-diam.
          ambilTransaksi = (start, end) => ambilTransaksiBudgetBulan(uid, { start, end, batas: null })
        } else {
          const { db } = getFirebase()
          const snapBudget = await ambilDocsCacheDulu(query(
            collection(db, 'users', uid, 'budget'),
            where('deleted', '==', false),
          ))
          budgets = snapBudget.docs.map((d) => ({ id: d.id, ...d.data() }))
          ambilTransaksi = async (start, end) => {
            const snap = await ambilDocsCacheDulu(query(
              collection(db, 'users', uid, 'transaksi'),
              where('deleted', '==', false),
              where('tanggal', '>=', start),
              where('tanggal', '<=', end),
              orderBy('tanggal', 'desc'),
              fbLimit(BATAS_DOKUMEN_QUERY),
            ))
            return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          }
        }

        const awal = bulanAwalRantai(budgets, bulan, tahun)
        let transaksiRiwayat = []
        if (awal) {
          const f = (th, bl, tgl) =>
            `${th}-${String(bl + 1).padStart(2, '0')}-${String(tgl).padStart(2, '0')}`
          const akhirLalu = new Date(tahun, bulan, 0)
          transaksiRiwayat = await ambilTransaksi(
            f(awal.tahun, awal.bulan, 1),
            f(akhirLalu.getFullYear(), akhirLalu.getMonth(), akhirLalu.getDate()),
          ) || []
        }
        if (!hidup) return
        setPerKategori(hitungRolloverMasuk({ budgets, transaksiRiwayat, bulan, tahun }).perKategori)
        setGagal(false)
      } catch {
        if (hidup) { setPerKategori({}); setGagal(true) }
      }
    }

    muat()
    const acara = [
      'myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted',
      'myduit:data-lokal-berubah',
    ]
    acara.forEach((a) => window.addEventListener(a, muat))
    return () => { hidup = false; acara.forEach((a) => window.removeEventListener(a, muat)) }
  }, [uid, bulan, tahun])

  return { perKategori, gagal }
}
