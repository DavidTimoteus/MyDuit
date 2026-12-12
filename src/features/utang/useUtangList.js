import { useEffect, useState } from 'react'
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { IS_DEMO_UID, MOCK_PEMBAYARAN_UTANG, MOCK_UTANG } from '../../lib/mockData.js'
import { ambilDocsCacheDulu } from '../../lib/db.js'
import { getFirebase } from '../../lib/firebase.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKePembayaran, barisKeUtang } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'

// Daftar utang/cicilan/piutang + riwayat pembayaran per utang (_pembayaran),
// satu jalur untuk layar Utang dan panel sisa aman di Rekening: demo dari
// mock, Supabase dari baris lokal, Firestore dari snapshot + cache-first.
export function useUtangList(uid) {
  const [list, setList] = useState([])
  useEffect(() => {
    if (!uid) return
    if (IS_DEMO_UID(uid)) {
      const muatDemo = () => setList(MOCK_UTANG.map((u) => ({ ...u, _pembayaran: MOCK_PEMBAYARAN_UTANG.filter((b) => b.utangId === u.id) })));
      muatDemo();
      const acaraDemo = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted'];
      window.addEventListener('myduit:utang-changed', muatDemo);
      acaraDemo.forEach((a) => window.addEventListener(a, muatDemo));
      return () => {
        window.removeEventListener('myduit:utang-changed', muatDemo);
        acaraDemo.forEach((a) => window.removeEventListener(a, muatDemo));
      };
    }
    if (konfigurasiSupabase().aktif) {
      let hidup = true
      const muat = () => Promise.all([daftarBarisLokal('utang', uid), daftarBarisLokal('pembayaran_utang', uid)])
        .then(([utang, bayar]) => {
          if (!hidup) return
          const perUtang = new Map()
          for (const b of bayar.map(barisKePembayaran)) {
            if (!perUtang.has(b.utangId)) perUtang.set(b.utangId, [])
            perUtang.get(b.utangId).push(b)
          }
          setList(utang.map(barisKeUtang).map((u) => {
            const pembayaran = perUtang.get(u.id) || []
            const terakhirBayar = pembayaran.reduce(
              (maks, b) => (b.tanggal && b.tanggal > maks ? b.tanggal : maks), '')
            return { ...u, terakhirBayar: terakhirBayar || undefined, _pembayaran: pembayaran }
          }))
        })
        .catch(() => { if (hidup) setList([]) })
      muat()
      window.addEventListener('myduit:data-lokal-berubah', muat)
      return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
    }
    const { db } = getFirebase()
    const q = query(
      collection(db, 'users', uid, 'utang'),
      where('deleted', '==', false),
      orderBy('createdAt', 'desc'),
    )
    // Riwayat pembayaran ikut dimuat: tempo cicilan dihitung dari alokasi
    // pembayaran ke periode bulanan (bayar 2x bulan ini = bulan ini + depan
    // lunas), bukan hanya dari tanggal terakhirBayar.
    const qBayar = query(
      collection(db, 'users', uid, 'pembayaranUtang'),
      where('deleted', '==', false),
    )
    let utangDocs = null
    let bayarDocs = []
    const gabung = () => {
      if (!utangDocs) return
      const perUtang = new Map()
      for (const b of bayarDocs) {
        if (!perUtang.has(b.utangId)) perUtang.set(b.utangId, [])
        perUtang.get(b.utangId).push(b)
      }
      setList(utangDocs.map((u) => ({ ...u, _pembayaran: perUtang.get(u.id) || [] })))
    }
    const unsubUtang = onSnapshot(
      q,
      (snap) => { utangDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); gabung() },
      () => setList([]),
    )
    // Pembayaran cache-first: riwayat tidak butuh realtime, listener utang
    // yang kecil tetap live. Muat ulang saat transaksi berubah di perangkat ini.
    let hidup = true
    const muatBayar = () => ambilDocsCacheDulu(qBayar)
      .then((snap) => { if (hidup) { bayarDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); gabung() } })
      .catch(() => { if (hidup) { bayarDocs = []; gabung() } })
    muatBayar()
    const acara = ['myduit:transaksi-added', 'myduit:transaksi-updated', 'myduit:transaksi-deleted']
    acara.forEach((a) => window.addEventListener(a, muatBayar))
    return () => { hidup = false; unsubUtang(); acara.forEach((a) => window.removeEventListener(a, muatBayar)) }
  }, [uid])
  return list
}

