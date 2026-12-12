import { useEffect, useState } from 'react'
import { IS_DEMO_UID } from '../../lib/mockData.js'
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { barisKeInvestasiAset, barisKeInvestasiTransaksi } from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { urutInvestasiTransaksi } from './investasi.js'

// Aset + riwayat investasi: demo dari contoh panel (localStorage),
// Supabase dari baris lokal hasil pull/optimistis. Firestore lama tidak
// punya investasi (produksi Supabase), daftar kosong.
export const DATA_DEMO_INVESTASI = {
  aset: [
    {
      id: 'inv-emas-contoh', nama: 'Emas', jenis: 'emas', satuan: 'gram',
      jumlah: 0.3, modalTotal: 300000, hargaSekarang: 1100000, version: 3,
    },
    {
      id: 'inv-reksa-contoh', nama: 'Reksadana Pasar Uang', jenis: 'reksadana', satuan: 'unit',
      jumlah: 300, modalTotal: 300000, hargaSekarang: 1050, version: 2,
    },
  ],
  transaksi: [
    {
      id: 'inv-tx-1', asetId: 'inv-emas-contoh', tipe: 'beli', tanggal: '2026-12-10', jam: '10:00', createdAt: '2026-12-10T03:00:00.000Z',
      jumlahSatuan: 0.8, hargaPerSatuan: 1000000, nilaiTransaksi: 800000, fee: 5000,
      akunId: 'a1', rekeningNama: 'BCA Utama',
    },
    {
      id: 'inv-tx-2', asetId: 'inv-emas-contoh', tipe: 'jual', tanggal: '2026-12-11', jam: '11:00', createdAt: '2026-12-11T04:00:00.000Z',
      jumlahSatuan: 0.2, hargaPerSatuan: 1200000, nilaiTransaksi: 240000, fee: 2000,
      modalTerlepas: 200000, untungRugiTerealisasi: 40000,
      akunId: 'a1', rekeningNama: 'BCA Utama',
    },
    {
      id: 'inv-tx-3', asetId: 'inv-emas-contoh', asetTujuanId: 'inv-reksa-contoh', tipe: 'tukar',
      tanggal: '2026-12-12', jam: '12:00', createdAt: '2026-12-12T05:00:00.000Z',
      jumlahSatuan: 0.3, hargaPerSatuan: 1100000, nilaiTransaksi: 330000,
      jumlahTujuan: 300, hargaTujuan: 1000, nilaiTujuan: 300000, fee: 1000,
      modalTerlepas: 300000, untungRugiTerealisasi: 30000,
      akunId: 'a1', rekeningNama: 'BCA Utama',
    },
  ],
}

export function useInvestasiList(uid) {
  const [data, setData] = useState({ aset: [], transaksi: [] })
  useEffect(() => {
    if (!uid) return
    if (IS_DEMO_UID(uid)) {
      try {
        const tersimpan = JSON.parse(localStorage.getItem(`myduit:investasi-lokal:${uid}`) || 'null')
        setData(tersimpan?.aset ? tersimpan : DATA_DEMO_INVESTASI)
      } catch { setData(DATA_DEMO_INVESTASI) }
      return
    }
    if (!konfigurasiSupabase().aktif) { setData({ aset: [], transaksi: [] }); return }
    let hidup = true
    const muat = () => Promise.all([
      daftarBarisLokal('investasi_aset', uid),
      daftarBarisLokal('investasi_transaksi', uid),
    ]).then(([aset, transaksi]) => {
      if (!hidup) return
      setData({
        aset: aset.map(barisKeInvestasiAset),
        // Urutan sama dengan replay koreksi: tanggal, jam, created_at, id.
        transaksi: transaksi.map(barisKeInvestasiTransaksi).sort(urutInvestasiTransaksi),
      })
    }).catch(() => { if (hidup) setData({ aset: [], transaksi: [] }) })
    muat()
    window.addEventListener('myduit:data-lokal-berubah', muat)
    return () => { hidup = false; window.removeEventListener('myduit:data-lokal-berubah', muat) }
  }, [uid])
  return data
}
