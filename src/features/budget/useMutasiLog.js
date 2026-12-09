// Langganan live ke koleksi mutasiLog (append-only) untuk menu Budget.
// Sengaja tidak pakai orderBy di query supaya tidak butuh composite index;
// pengurutan dilakukan di mutasiKoreksi.js beserta penggabungan data legacy.
import { useEffect, useState } from 'react'
import { limit, onSnapshot, query, where } from 'firebase/firestore'
import { userCol } from '../../lib/db.js'
import { IS_DEMO_UID } from '../../lib/mockData.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKeMutasiLog } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'

const BATAS = 200

export function useMutasiLog(uid) {
  const [logs, setLogs] = useState([])

  useEffect(() => {
    if (!uid || IS_DEMO_UID(uid)) {
      setLogs([])
      return undefined
    }
    if (konfigurasiSupabase().aktif) {
      // Riwayat koreksi dari baris lokal per-UID (pull mutasi_log, migrasi
      // 0007); jangan sentuh Firestore dengan UID Supabase.
      let hidup = true
      const muat = () => daftarBarisLokal('mutasi_log', uid)
        .then((baris) => { if (hidup) setLogs(baris.slice(-BATAS).map(barisKeMutasiLog)) })
        .catch(() => { if (hidup) setLogs([]) })
      muat()
      window.addEventListener('myduit:data-lokal-berubah', muat)
      return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
    }
    const q = query(userCol(uid, 'mutasiLog'), where('deleted', '==', false), limit(BATAS))
    return onSnapshot(
      q,
      (snap) => setLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => console.warn('[mutasiLog] gagal memuat:', e?.message ?? e),
    )
  }, [uid])

  return logs
}
