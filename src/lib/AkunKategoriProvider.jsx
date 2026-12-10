import { useEffect, useMemo, useState } from 'react'
import { EVENT_URUTAN_REKENING, bacaUrutanRekening, urutkanAkun } from './urutanRekening.js'
import { AkunKategoriCtx, langgananAkunKategori } from './useAkunKategori.js'
import { getFirebase } from './firebase.js'
import { konfigurasiSupabase } from './supabaseAdapter.js'
import { IS_DEMO_UID } from './mockData.js'

/**
 * Membuka SATU langganan akun+kategori untuk seluruh aplikasi.
 * Lihat penjelasan lengkap di useAkunKategori.js.
 */
export default function AkunKategoriProvider({ uid, children }) {
  const [akunList, setAkunList] = useState([])
  const [kategoriList, setKategoriList] = useState([])
  const [siap, setSiap] = useState(false)
  const [versiUrutan, setVersiUrutan] = useState(0)
  useEffect(() => {
    const naik = () => setVersiUrutan((v) => v + 1)
    window.addEventListener(EVENT_URUTAN_REKENING, naik)
    return () => window.removeEventListener(EVENT_URUTAN_REKENING, naik)
  }, [])
  // Urutan pilihan user berlaku di semua tempat (kartu + dropdown rekening).
  const akunTerurut = useMemo(
    () => { void versiUrutan; return urutkanAkun(akunList, bacaUrutanRekening(uid)) },
    [akunList, uid, versiUrutan],
  )

  useEffect(() => {
    if (!uid) {
      setAkunList([])
      setKategoriList([])
      setSiap(false)
      return
    }
    const db = (IS_DEMO_UID(uid) || konfigurasiSupabase().aktif) ? null : getFirebase().db
    return langgananAkunKategori(db, uid, {
      onAkun: setAkunList,
      onKategori: setKategoriList,
      onSiap: setSiap,
    })
  }, [uid])

  return (
    <AkunKategoriCtx.Provider value={{ akunList: akunTerurut, kategoriList, siap }}>
      {children}
    </AkunKategoriCtx.Provider>
  )
}
