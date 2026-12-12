// Baca transaksi Statistik dari baris lokal Supabase per-UID saat
// VITE_BACKEND=supabase (hasil pull + tulisan optimistis), pola sama dengan
// laporan.js. Mengembalikan null bila backend bukan Supabase supaya pemanggil
// memakai jalur Firestore yang lama; demo ditangani pemanggil.
import { konfigurasiSupabase } from '../../lib/supabaseAdapter.js'
import { daftarBarisLokal } from '../../lib/supabaseSync.js'
import { barisKeTransaksi } from '../../lib/supabaseDb.js'
import { kelasArus } from './analisisKeuangan.js'

// Saring + urutkan baris mentah tabel transaksi seperti query Firestore lama:
// deleted=false, tanggal dalam [start, end] bila diberikan, terbaru dulu,
// dibatasi `batas` dokumen. Baris soft-delete (deleted_at/deleted) dibuang
// di sini juga sebagai pertahanan kedua selain daftarBarisLokal.
export function saringTransaksiStatistik(baris, { start = null, end = null, batas = null } = {}) {
  const hasil = (baris || [])
    .filter((r) => r && !r.deleted_at && !r.deleted)
    .map(barisKeTransaksi)
    .filter((t) => (!start || t.tanggal >= start) && (!end || t.tanggal <= end))
    .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal))
      || String(b.jam || '').localeCompare(String(a.jam || '')))
  return batas ? hasil.slice(0, batas) : hasil
}

export async function ambilTransaksiStatistik(uid, opsi = {}, deps = {}) {
  if (!deps.daftar && !konfigurasiSupabase().aktif) return null
  const daftar = deps.daftar || ((tabel) => daftarBarisLokal(tabel, uid))
  return saringTransaksiStatistik(await daftar('transaksi'), opsi)
}

// --- Definisi Statistik sama dengan Analisis (audit 12 Des 2026) ---
// Pemasukan = pemasukan sejati saja; pengeluaran = konsumsi + biaya
// keuangan saja. Bayar utang, beri/terima piutang, pinjaman masuk, dan
// pindah rekening sendiri adalah arus neraca: ditampilkan terpisah,
// tidak masuk rata harian/proyeksi/tren/insight. Kelasnya kelasArus
// yang sama dari analisisKeuangan.js, bukan regex salinan.
export function ringkasStatistik(docs, { katById = {}, namaLainnya = 'Lainnya', konversi = null } = {}) {
  let in_ = 0
  let out = 0
  let inBasis = 0
  let outBasis = 0
  let konsumsiBasis = 0
  let biayaBasis = 0
  let neracaMasuk = 0
  let neracaKeluar = 0
  let neracaMasukBasis = 0
  let neracaKeluarBasis = 0
  const grupIn = {}
  const grupOut = {}
  const grupOutBasis = {}
  const harian = {}
  const bulanan = {}
  for (const t of docs || []) {
    const kelas = kelasArus(t, katById[t.kategoriId] || t.kategoriNama || '')
    if (!kelas) continue
    const nBasis = Math.abs(Number(t.jumlah) || 0)
    const n = konversi ? konversi(t, nBasis) : nBasis
    if (kelas === 'neraca') {
      if (t.jenis === 'pemasukan') { neracaMasuk += n; neracaMasukBasis += nBasis }
      else if (t.jenis === 'pengeluaran') { neracaKeluar += n; neracaKeluarBasis += nBasis }
      continue
    }
    const masuk = kelas === 'pemasukan'
    const namaFallback = t.kategoriNama || namaLainnya
    const kKey = t.kategoriId && katById[t.kategoriId] ? t.kategoriId : `nama:${namaFallback}`
    const namaTampil = (t.kategoriId && katById[t.kategoriId]) || t.kategoriNama || namaLainnya
    const bucket = masuk ? grupIn : grupOut
    if (masuk) {
      in_ += n
      inBasis += nBasis
    } else {
      out += n
      outBasis += nBasis
      if (kelas === 'biaya') biayaBasis += nBasis
      else konsumsiBasis += nBasis
      if (!grupOutBasis[kKey]) grupOutBasis[kKey] = { id: kKey, nama: namaTampil, total: 0 }
      grupOutBasis[kKey].total += nBasis
    }
    if (!bucket[kKey]) bucket[kKey] = { id: kKey, nama: namaTampil, total: 0 }
    bucket[kKey].total += n
    const tgl = String(t.tanggal || '').slice(0, 10)
    if (tgl) {
      const bulanKey = tgl.slice(0, 7)
      harian[tgl] = harian[tgl] || { in: 0, out: 0 }
      harian[tgl][masuk ? 'in' : 'out'] += n
      bulanan[bulanKey] = bulanan[bulanKey] || { in: 0, out: 0 }
      bulanan[bulanKey][masuk ? 'in' : 'out'] += n
    }
  }
  const toArr = (m) => Object.values(m).sort((a, b) => b.total - a.total)
  return {
    in_,
    out,
    saldo: in_ - out,
    pemasukan: toArr(grupIn),
    pengeluaran: toArr(grupOut),
    harian,
    bulanan,
    neracaMasuk,
    neracaKeluar,
    basis: {
      in_: inBasis,
      out: outBasis,
      saldo: inBasis - outBasis,
      pengeluaran: toArr(grupOutBasis),
      neracaMasuk: neracaMasukBasis,
      neracaKeluar: neracaKeluarBasis,
    },
    arus: { pemasukan: inBasis, konsumsi: konsumsiBasis, biaya: biayaBasis },
  }
}

const isoTgl = (tahun, bulan, tanggal) =>
  `${tahun}-${String(bulan + 1).padStart(2, '0')}-${String(tanggal).padStart(2, '0')}`

// Rentang pembanding setara hari-ke-hari (audit 12 Des 2026): periode
// berjalan dibandingkan tgl 1..hari ini vs tgl 1..hari yang sama periode
// lalu, bukan bulan belum penuh vs bulan lalu penuh. Periode lampau
// yang sudah penuh dibandingkan penuh. batasKini = tanggal terakhir
// periode aktif yang ikut dibandingkan (null = seluruh periode).
export function rentangBandingSetara({ mode = 'bulanan', bulan, tahun, now = new Date() } = {}) {
  if (mode === 'tahunan') {
    if (tahun === now.getFullYear()) {
      const akhirPrev = Math.min(now.getDate(), new Date(tahun - 1, now.getMonth() + 1, 0).getDate())
      return {
        start: isoTgl(tahun - 1, 0, 1),
        end: isoTgl(tahun - 1, now.getMonth(), akhirPrev),
        batasKini: isoTgl(tahun, now.getMonth(), now.getDate()),
        hari: now.getDate(),
      }
    }
    return { start: isoTgl(tahun - 1, 0, 1), end: isoTgl(tahun - 1, 11, 31), batasKini: null, hari: null }
  }
  const prev = bulan === 0 ? { tahun: tahun - 1, bulan: 11 } : { tahun, bulan: bulan - 1 }
  const akhirPrevPenuh = new Date(prev.tahun, prev.bulan + 1, 0).getDate()
  if (tahun === now.getFullYear() && bulan === now.getMonth()) {
    return {
      start: isoTgl(prev.tahun, prev.bulan, 1),
      end: isoTgl(prev.tahun, prev.bulan, Math.min(now.getDate(), akhirPrevPenuh)),
      batasKini: isoTgl(tahun, bulan, now.getDate()),
      hari: now.getDate(),
    }
  }
  return {
    start: isoTgl(prev.tahun, prev.bulan, 1),
    end: isoTgl(prev.tahun, prev.bulan, akhirPrevPenuh),
    batasKini: null,
    hari: null,
  }
}
