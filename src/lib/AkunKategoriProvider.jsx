import { useEffect, useState } from 'react'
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
    <AkunKategoriCtx.Provider value={{ akunList, kategoriList, siap }}>
      {children}
    </AkunKategoriCtx.Provider>
  )
}
