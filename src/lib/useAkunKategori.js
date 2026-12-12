import { IS_DEMO_UID, MOCK_AKUN, MOCK_KATEGORI } from './mockData.js';
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { EVENT_URUTAN_REKENING, bacaUrutanRekening, urutkanAkun } from './urutanRekening.js'
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { seedKategoriJikaKosong } from './db.js'
import { getFirebase } from './firebase.js'
import { konfigurasiSupabase } from './supabaseAdapter.js'
import { barisKeAkun, barisKeKategori } from './supabaseDb.js'
import { daftarBarisLokal } from './supabaseSync.js'

/**
 * Langganan akun + kategori.
 *
 * `AkunKategoriProvider` (file AkunKategoriProvider.jsx) membuka SATU langganan
 * di root dan membagikannya lewat context — itu jalur normalnya. Hook ini
 * membaca context tersebut; kalau dipanggil di luar provider (mis. komponen
 * portal) ia membuka langganan sendiri sebagai fallback supaya tidak crash.
 *
 * Mengapa satu langganan bersama penting: sebelumnya hook ini mandiri, dan enam
 * komponen memakainya (Transaksi, RightPanel, Statistik, Budget, Rekening,
 * Utang) — dua di antaranya di tab yang sama. Satu halaman bisa menahan 12
 * langganan untuk dua koleksi yang sama, sehingga tiap perubahan memicu
 * belasan pembacaan dokumen dan render, menguras kuota Firestore dan baterai.
 */

export const AkunKategoriCtx = createContext(null)

const QUERY_AKUN = (db, uid) =>
  query(collection(db, 'users', uid, 'akun'), where('deleted', '==', false))

const QUERY_KATEGORI = (db, uid) =>
  query(
    collection(db, 'users', uid, 'kategori'),
    where('deleted', '==', false),
    orderBy('nama', 'asc'),
  )

/** Dedupe defensif per-jenis & per-nama (mempertahankan kategori dengan nama sama pada jenis berbeda, mis. 'Lainnya'). */
export function dedupeKategori(docs) {
  const seen = new Set()
  const list = []
  for (const d of docs) {
    const data = d.data()
    const jenis = (data.jenis ?? '').toLowerCase()
    const nama = (data.nama ?? '').toLowerCase()
    const key = `${jenis}::${nama}`
    if (seen.has(key)) continue
    seen.add(key)
    list.push({ id: d.id, ...data })
  }
  return list
}

/** Buka dua langganan; kembalikan fungsi pembersih. */
export function langgananAkunKategori(db, uid, { onAkun, onKategori, onSiap }) {
  if (IS_DEMO_UID(uid)) {
    const muatDemo = () => {
      // Salinan array baru: mutasi demo mengganti elemen MOCK_AKUN di tempat,
      // referensi sama membuat React menganggap tidak ada perubahan dan saldo
      // di UI basi (mis. sesudah beri piutang memotong saldo sumber dana).
      onAkun([...MOCK_AKUN]);
      onKategori([...MOCK_KATEGORI]);
      onSiap(true);
    };
    muatDemo();
    // Saldo demo bergerak lewat simpanTransaksi juga (impor CSV, catat
    // cepat): dengarkan event transaksi agar saldo UI tidak basi.
    const acara = ['myduit:utang-changed', 'myduit:transaksi-added', 'myduit:transaksi-deleted', 'myduit:transaksi-updated'];
    acara.forEach((a) => window.addEventListener(a, muatDemo));
    return () => acara.forEach((a) => window.removeEventListener(a, muatDemo));
  }
  if (konfigurasiSupabase().aktif) {
    let hidup = true
    const muat = () => Promise.all([daftarBarisLokal('akun', uid), daftarBarisLokal('kategori', uid)])
      .then(([akun, kategori]) => {
        if (!hidup) return
        onAkun(akun.map(barisKeAkun))
        onKategori(kategori.map(barisKeKategori))
        onSiap(true)
      })
      .catch(() => { if (hidup) onSiap(true) })
    muat()
    window.addEventListener('myduit:data-lokal-berubah', muat)
    return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
  }
  const unsubs = []

  // Seed kategori default sekali (diabaikan bila offline & database kosong).
  seedKategoriJikaKosong(uid).catch(() => {})

  unsubs.push(
    onSnapshot(
      QUERY_AKUN(db, uid),
      (snap) => {
        onAkun(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
        onSiap(true)
      },
      // Error (mis. offline & cache kosong): tandai siap agar UI tidak menunggu
      // selamanya di skeleton.
      () => onSiap(true),
    ),
  )

  unsubs.push(
    onSnapshot(
      QUERY_KATEGORI(db, uid),
      (snap) => {
        onKategori(dedupeKategori(snap.docs))
        onSiap(true)
      },
      () => onSiap(true),
    ),
  )

  return () => unsubs.forEach((u) => u())
}

export function useAkunKategori(uid) {
  // Jumlah hook harus SAMA di setiap render. Karena itu hook fallback selalu
  // dipanggil, tetapi diberi uid null saat context tersedia sehingga ia tidak
  // membuka langganan apa pun. Memanggilnya secara kondisional (ctx ? ... )
  // mengubah jumlah hook antar-render dan React melempar error yang membuat
  // seluruh halaman kosong.
  const ctx = useContext(AkunKategoriCtx)
  const mandiri = useAkunKategoriMandiri(ctx ? null : uid)
  return ctx ?? mandiri
}

function useAkunKategoriMandiri(uid) {
  const [akunList, setAkunList] = useState([])
  const [kategoriList, setKategoriList] = useState([])
  const [siap, setSiap] = useState(false)

  useEffect(() => {
    if (!uid) return
    // Mode Supabase/demo tidak menyentuh Firebase sama sekali.
    const db = (IS_DEMO_UID(uid) || konfigurasiSupabase().aktif) ? null : getFirebase().db
    return langgananAkunKategori(db, uid, {
      onAkun: setAkunList,
      onKategori: setKategoriList,
      onSiap: setSiap,
    })
  }, [uid])

  const [versiUrutan, setVersiUrutan] = useState(0)
  useEffect(() => {
    const naik = () => setVersiUrutan((v) => v + 1)
    window.addEventListener(EVENT_URUTAN_REKENING, naik)
    return () => window.removeEventListener(EVENT_URUTAN_REKENING, naik)
  }, [])
  const akunTerurut = useMemo(
    () => { void versiUrutan; return urutkanAkun(akunList, bacaUrutanRekening(uid)) },
    [akunList, uid, versiUrutan],
  )
  return { akunList: akunTerurut, kategoriList, siap }
}
