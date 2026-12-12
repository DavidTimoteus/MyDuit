import { IS_DEMO_UID, MOCK_BUDGET } from '../../lib/mockData.js';
import { useEffect, useState } from 'react'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { getFirebase } from '../../lib/firebase.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKeBudget } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'

// Langganan budget bulan berjalan (equality saja — tak butuh composite index).
export function useBudgetBulan(uid, bulan, tahun) {
  const [list, setList] = useState([])
  useEffect(() => {
    if (!uid) {
      setList([])
      return
    }
    if (IS_DEMO_UID(uid)) {
      // Saring per bulan seperti jalur nyata; tanpa ini anggaran bulan
      // lain ikut tampil dan rollover demo dobel hitung.
      setList(MOCK_BUDGET.filter((b) => !b.deleted && b.bulan === bulan && b.tahun === tahun));
      return () => {};
    }
    if (konfigurasiSupabase().aktif) {
      let hidup = true
      const muat = () => daftarBarisLokal('budget', uid)
        .then((baris) => {
          if (!hidup) return
          setList(baris.map(barisKeBudget).filter((b) => b.bulan === bulan && b.tahun === tahun))
        })
        .catch(() => { if (hidup) setList([]) })
      muat()
      window.addEventListener('myduit:data-lokal-berubah', muat)
      return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
    }
    const { db } = getFirebase()
    const q = query(
      collection(db, 'users', uid, 'budget'),
      where('deleted', '==', false),
      where('bulan', '==', bulan),
      where('tahun', '==', tahun),
    )
    return onSnapshot(
      q,
      (snap) => setList(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => {
        console.warn('[budget] snapshot gagal:', e?.message ?? e)
        setList([])
      },
    )
  }, [uid, bulan, tahun])
  return list
}
