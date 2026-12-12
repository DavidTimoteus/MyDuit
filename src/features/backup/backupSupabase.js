import { t as tr } from '../../lib/i18n.js'
// Ekspor backup dari data lokal Supabase (IndexedDB per-UID) dengan format
// berkas yang sama seperti ekspor Firestore, supaya berkas bisa dipulihkan
// lewat jalur impor Supabase maupun versi Firestore. Kolom internal server
// (user_id, version, *_cache) tidak ikut keluar.
import {
  barisKeAkun, barisKeBudget, barisKeInvestasiAset, barisKeInvestasiTransaksi, barisKeKategori, barisKeMutasiLog, barisKePembayaran, barisKeTransaksi, barisKeUtang,
} from '../../lib/supabaseDb.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { bacaBasisMataUang } from '../../lib/kurs.js'
import { normalisasiDataBackup } from './normalisasiBackup.js'

const tanpaVersi = ({ version: _v, ...rest }) => ({ ...rest, deleted: false })

export function buatBackupDariBarisLokal(baris, { uid, baseCurrency = 'IDR', exportedAt } = {}) {
  // Baris soft-delete tidak boleh ikut ekspor (akan hidup lagi saat restore).
  baris = Object.fromEntries(Object.entries(baris).map(([k, v]) => [k, (v || []).filter((r) => !r.deleted_at)]))
  const data = {
    akun: (baris.akun || []).map((r) => tanpaVersi(barisKeAkun(r))),
    kategori: (baris.kategori || []).map((r) => tanpaVersi(barisKeKategori(r))),
    transaksi: (baris.transaksi || []).map((r) => {
      const t = tanpaVersi(barisKeTransaksi(r))
      // Postgres memakai 'pindah'; format backup/Firestore 'pindah saldo'.
      if (t.jenis === 'pindah') t.jenis = 'pindah saldo'
      for (const k of ['akunId', 'dariId', 'keId', 'kategoriId', 'utangId', 'pembayaranUtangId', 'refStruk', 'investasiTransaksiId', 'investasiTipe', 'investasiPeran']) {
        if (t[k] == null) delete t[k]
      }
      return t
    }),
    budget: (baris.budget || []).map((r) => tanpaVersi(barisKeBudget(r))),
    utang: (baris.utang || []).map((r) => tanpaVersi(barisKeUtang(r))),
    pembayaranUtang: (baris.pembayaran_utang || []).map((r) => tanpaVersi(barisKePembayaran(r))),
    investasiAset: (baris.investasi_aset || []).map((r) => tanpaVersi(barisKeInvestasiAset(r))),
    investasiTransaksi: (baris.investasi_transaksi || []).map((r) => {
      const t = tanpaVersi(barisKeInvestasiTransaksi(r))
      for (const k of ['asetTujuanId', 'jumlahTujuan', 'hargaTujuan', 'nilaiTujuan', 'modalTerlepas', 'untungRugiTerealisasi', 'transaksiPokokId', 'transaksiPokokTujuanId', 'transaksiFeeId', 'transaksiHasilId']) {
        if (t[k] == null) delete t[k]
      }
      return t
    }),
    mutasiLog: (baris.mutasi_log || []).map((r) => {
      const m = tanpaVersi(barisKeMutasiLog(r))
      if (m.transaksiId == null) delete m.transaksiId
      return m
    }),
  }
  return {
    app: 'MyDuit',
    version: 1,
    baseCurrency: /^[A-Z]{3}$/.test(baseCurrency || '') ? baseCurrency : 'IDR',
    exportedAt: exportedAt || new Date().toISOString(),
    uid,
    data: normalisasiDataBackup(data),
  }
}

export async function eksporBackupSupabase(uid, deps = {}) {
  if (!uid) throw new Error(tr('err_perlu_login_ekspor_backup'))
  const daftar = deps.daftar || daftarBarisLokal
  const tabel = ['akun', 'kategori', 'transaksi', 'budget', 'utang', 'pembayaran_utang', 'mutasi_log', 'investasi_aset', 'investasi_transaksi']
  const baris = {}
  for (const t of tabel) baris[t] = await daftar(t, uid)
  return buatBackupDariBarisLokal(baris, {
    uid,
    baseCurrency: deps.baseCurrency || bacaBasisMataUang() || 'IDR',
  })
}
