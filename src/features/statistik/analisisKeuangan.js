// Analisis keuangan deskriptif MyDuit (murni, tanpa React/jaringan).
//
// Prinsip: setiap angka punya definisi yang bisa dibuka di UI, patokan
// disebut sumbernya sebagai rentang/batas atas, dan tidak ada vonis
// sehat/boros, skor karangan, atau rekomendasi produk/investasi.
// Edukasi, bukan nasihat keuangan personal.
//
// Tiga kelas arus:
// - konsumsi: pengeluaran hidup sehari-hari.
// - neraca: pokok utang, beri/terima piutang, transfer antar-rekening
//   sendiri, pinjaman masuk. Mengubah saldo dan utang/piutang berlawanan
//   arah, jadi bukan pemasukan/pengeluaran sejati.
// - biaya keuangan: bunga/admin/denda yang TERDETEKSI dari kategori atau
//   catatan. Batas jujur: bunga yang menyatu di dalam cicilan tanpa
//   catatan terpisah tidak bisa dipisahkan dari data yang ada, jadi
//   pembayaran cicilan tercatat masuk neraca apa adanya.
//
// Savings rate = (pemasukan tercatat sejati - konsumsi - biaya keuangan)
// / pemasukan tercatat sejati. Disebut "pemasukan tercatat" karena data
// transaksi tidak tahu penghasilan kotor/bersih pengguna.

import { hitungSisaAman, jadwalBayaran } from '../budget/sisaAman.js'

const angka = (v) => {
  const n = Math.round(Number(v) || 0)
  return Number.isFinite(n) ? n : 0
}
const teks = (v) => String(v || '').trim().toLowerCase()
const kunciBulan = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const isoHari = (d) => `${kunciBulan(d)}-${String(d.getDate()).padStart(2, '0')}`

function geserBulan(d, n) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

const KATEGORI_NERACA = /\b(utang|cicilan|piutang|pinjaman)\b/
const KATEGORI_BIAYA = /\b(bunga|denda|admin|biaya keuangan|biaya layanan)\b/
const CATATAN_BIAYA = /\b(bunga|denda|biaya admin|admin bank|biaya layanan)\b/
const CATATAN_NERACA = /^(beri piutang|bayar utang|bayar cicilan|terima piutang|pelunasan|terima pinjaman)\b/

// Kelas satu transaksi: 'konsumsi' | 'neraca' | 'biaya' | 'pemasukan' | null
export function kelasArus(t, namaKategori = '') {
  if (!t || t.deleted) return null
  const jenis = teks(t.jenis)
  if (jenis === 'pindah saldo' || jenis === 'transfer' || (t.dariId && t.keId)) return 'neraca'
  if (jenis !== 'pemasukan' && jenis !== 'pengeluaran') return null
  const kat = teks(namaKategori || t.kategoriNama)
  const catatan = teks(t.catatan)
  if (jenis === 'pengeluaran' && (KATEGORI_BIAYA.test(kat) || CATATAN_BIAYA.test(catatan))) return 'biaya'
  if (t.utangId || t.pembayaranUtangId || KATEGORI_NERACA.test(kat) || CATATAN_NERACA.test(catatan)) return 'neraca'
  return jenis === 'pemasukan' ? 'pemasukan' : 'konsumsi'
}

function ringkasKosong() {
  return { pemasukan: 0, konsumsi: 0, biaya: 0, neracaMasuk: 0, neracaKeluar: 0, jumlah: 0 }
}

function tambahRingkas(r, t, kelas) {
  const n = Math.abs(angka(t.jumlah))
  r.jumlah += 1
  if (kelas === 'pemasukan') r.pemasukan += n
  else if (kelas === 'konsumsi') r.konsumsi += n
  else if (kelas === 'biaya') r.biaya += n
  else if (kelas === 'neraca') {
    if (teks(t.jenis) === 'pemasukan') r.neracaMasuk += n
    else if (teks(t.jenis) === 'pengeluaran') r.neracaKeluar += n
    // pindah saldo sendiri: keluar-masuk sama besar, tidak dihitung dua sisi.
  }
}

export function savingsRate(r) {
  if (!r || r.pemasukan <= 0) return null
  return (r.pemasukan - r.konsumsi - r.biaya) / r.pemasukan
}

// Penanda kategori wajib: lokal per perangkat per pengguna (pola favorit
// Catat Cepat), tanpa migrasi. Nilai: { [kategoriId]: true|false } hanya
// untuk pilihan yang diubah pengguna; sisanya ikut default nama kategori.
export function kunciWajib(uid) {
  return `myduit:kategori-wajib:${String(uid ?? '')}`
}

function penyimpananAman(storage) {
  if (storage) return storage
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

export function muatWajib(uid, storage) {
  const s = penyimpananAman(storage)
  if (!s || !uid) return {}
  try {
    const mentah = JSON.parse(s.getItem(kunciWajib(uid)) || '{}')
    if (!mentah || typeof mentah !== 'object' || Array.isArray(mentah)) return {}
    const bersih = {}
    for (const [k, v] of Object.entries(mentah)) if (typeof v === 'boolean') bersih[k] = v
    return bersih
  } catch {
    return {}
  }
}

export function simpanWajib(uid, peta, storage) {
  const s = penyimpananAman(storage)
  if (!s || !uid) return false
  try {
    s.setItem(kunciWajib(uid), JSON.stringify(peta || {}))
    return true
  } catch {
    return false
  }
}

const NAMA_WAJIB_DEFAULT = /(makanan|transportasi|transport|tagihan|utilitas|kesehatan|pendidikan|sewa|listrik|internet|belanja bulanan|food|groceries|utilities|health|education|rent)/

export function wajibDefault(namaKategori) {
  return NAMA_WAJIB_DEFAULT.test(teks(namaKategori))
}

const KONSUMTIF_TERDETEKSI = /(paylater|kartu kredit|credit card|pinjaman online|pinjol|kredit konsumtif)/

function tanggalDariNilai(v) {
  if (!v) return null
  if (typeof v === 'object' && Number.isFinite(v.seconds)) return new Date(v.seconds * 1000)
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

export function hitungAnalisis({
  transaksi = [],
  akunList = [],
  utangList = [],
  kategoriList = [],
  wajibOverrides = {},
  now: nowRef = new Date(),
} = {}) {
  const now = new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate())
  const katById = new Map((kategoriList || []).filter(Boolean).map((k) => [k.id, k]))
  const namaKat = (t) => katById.get(t.kategoriId)?.nama || t.kategoriNama || ''

  // --- Agregat per bulan kalender (12 bulan terakhir termasuk berjalan) ---
  const perBulan = new Map()
  const wajibPerBulan = new Map()
  let bulanPertamaData = null
  let tanggalTerakhirData = null
  let jumlahTransaksi = 0
  const kategoriPengeluaran = (kategoriList || []).filter(
    (k) => k && !k.deleted && teks(k.jenis) !== 'pemasukan',
  )
  const wajibKategori = kategoriPengeluaran.map((k) => {
    const bawaan = wajibDefault(k.nama)
    const wajib = typeof wajibOverrides[k.id] === 'boolean' ? wajibOverrides[k.id] : bawaan
    return { id: k.id, nama: k.nama || '', wajib, bawaan }
  })
  const wajibIds = new Set(wajibKategori.filter((k) => k.wajib).map((k) => k.id))

  for (const t of transaksi || []) {
    const kelas = kelasArus(t, namaKat(t))
    if (!kelas) continue
    const tgl = String(t.tanggal || '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) continue
    const mk = tgl.slice(0, 7)
    if (!perBulan.has(mk)) perBulan.set(mk, ringkasKosong())
    tambahRingkas(perBulan.get(mk), t, kelas)
    jumlahTransaksi += 1
    if (!bulanPertamaData || mk < bulanPertamaData) bulanPertamaData = mk
    if (!tanggalTerakhirData || tgl > tanggalTerakhirData) tanggalTerakhirData = tgl
    if (kelas === 'konsumsi' && wajibIds.has(t.kategoriId)) {
      wajibPerBulan.set(mk, (wajibPerBulan.get(mk) || 0) + Math.abs(angka(t.jumlah)))
    }
  }
  const ringkasBulan = (mk) => perBulan.get(mk) || ringkasKosong()
  const adaCakupan = (mk) => bulanPertamaData !== null && mk >= bulanPertamaData

  // Bulan penuh terakhir (tidak termasuk bulan berjalan yang belum selesai).
  const bulanPenuh = (n) => {
    const hasil = []
    for (let i = 1; i <= n; i++) {
      const mk = kunciBulan(geserBulan(now, -i))
      if (adaCakupan(mk)) hasil.push(mk)
    }
    return hasil
  }

  // --- Posisi: kekayaan bersih + tren perkiraan dari arus sejati ---
  const saldo = (akunList || []).filter((a) => a && !a.deleted)
    .reduce((s, a) => s + angka(a.saldo), 0)
  let piutang = 0
  let utang = 0
  for (const u of utangList || []) {
    if (!u || u.deleted) continue
    const sisa = Math.max(0, angka(u.sisa))
    if (u.arah === 'piutang') piutang += sisa
    else utang += sisa
  }
  const kekayaanBersih = saldo + piutang - utang
  // Perubahan kekayaan bersih per bulan = pemasukan sejati - konsumsi -
  // biaya (arus neraca saling meniadakan). Tren ditarik mundur dari posisi
  // sekarang; utang/piutang baru tanpa transaksi dan koreksi saldo manual
  // tidak tertangkap — disebut apa adanya di UI.
  const trenPosisi = []
  {
    let nilaiAkhir = kekayaanBersih
    const mundur = []
    for (let i = 0; i < 6; i++) {
      const mk = kunciBulan(geserBulan(now, -i))
      const r = ringkasBulan(mk)
      const perubahan = r.pemasukan - r.konsumsi - r.biaya
      mundur.push({ bulan: mk, nilai: nilaiAkhir, perubahan, adaData: adaCakupan(mk) })
      nilaiAkhir -= perubahan
    }
    trenPosisi.push(...mundur.reverse())
  }

  // --- Arus kas: savings rate tren 3/6/12 + baseline penghasilan ---
  const trenArus = {}
  for (const n of [3, 6, 12]) {
    const total = ringkasKosong()
    let bulanAda = 0
    for (let i = 0; i < n; i++) {
      const mk = kunciBulan(geserBulan(now, -i))
      if (!adaCakupan(mk)) continue
      bulanAda += 1
      const r = ringkasBulan(mk)
      total.pemasukan += r.pemasukan
      total.konsumsi += r.konsumsi
      total.biaya += r.biaya
      total.neracaMasuk += r.neracaMasuk
      total.neracaKeluar += r.neracaKeluar
      total.jumlah += r.jumlah
    }
    trenArus[n] = { ...total, bulanAda, rate: savingsRate(total) }
  }
  const bulanBaseline = bulanPenuh(6)
  const pemasukanBulanPenuh = bulanBaseline.map((mk) => ringkasBulan(mk).pemasukan)
  let baseline = null
  if (pemasukanBulanPenuh.length) {
    const urut = [...pemasukanBulanPenuh].sort((a, b) => a - b)
    // Persentil 25 nearest-rank: bulan rendah, bukan rata-rata yang gagal
    // di separuh bulan untuk penghasilan tidak tetap.
    baseline = urut[Math.max(0, Math.ceil(0.25 * urut.length) - 1)]
  }
  const sisaAman = hitungSisaAman({ akunList, utangList, now })

  // --- Ketahanan: dana darurat dalam bulan pengeluaran wajib ---
  const bulanWajib = bulanPenuh(3)
  const wajibBulanan = bulanWajib.length
    ? Math.round(bulanWajib.reduce((s, mk) => s + (wajibPerBulan.get(mk) || 0), 0) / bulanWajib.length)
    : null
  const danaDaruratBulan = wajibBulanan && wajibBulanan > 0 ? saldo / wajibBulanan : null

  // --- Beban utang: beban bulan berjalan vs batas atas OJK 30% ---
  // Beban bulan berjalan = cicilan terjadwal bulan ini (termasuk
  // tunggakan periode lampau yang belum lunas) + sisa utang non-cicilan
  // yang jatuh tempo bulan ini atau sudah lewat tempo (dihitung sekali).
  // Beban bulan depan = cicilan terjadwal bulan depan + utang non-cicilan
  // jatuh tempo bulan depan; tampil terpisah, tidak masuk persen bulan
  // ini. Jadwalnya jadwalBayaran sisaAman yang sama persis, kecuali satu
  // beda yang disengaja: utang tanpa tanggal jatuh tempo di sisa aman
  // dihitung sekarang (konservatif), di sini tidak dikarang bulannya —
  // disebut belum terjadwal dan tidak masuk persen. Piutang tidak pernah
  // masuk. Cicilan per bulan dibatasi sisa (jadwalBayaran), jadi sisa
  // total tidak dobel dengan cicilannya.
  const akhirBulanIni = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const akhirBulanDepan = new Date(now.getFullYear(), now.getMonth() + 2, 0)
  let cicilanBulanIni = 0
  let utangBulanIni = 0
  let cicilanBulanDepan = 0
  let utangBulanDepan = 0
  let cicilanKonsumtif = 0
  const konsumtifTerdeteksi = []
  let belumTerjadwalJumlah = 0
  let belumTerjadwalSisa = 0
  for (const u of utangList || []) {
    if (!u || u.deleted || u.arah === 'piutang') continue
    const sisa = Math.max(0, angka(u.sisa))
    if (sisa <= 0) continue
    const cicilan = u.tipe === 'Cicilan' && angka(u.cicilanPerBulan) > 0
    if (cicilan && KONSUMTIF_TERDETEKSI.test(teks(`${u.namaPihak || ''} ${u.deskripsi || ''}`))) {
      cicilanKonsumtif += Math.min(sisa, angka(u.cicilanPerBulan))
      konsumtifTerdeteksi.push(u.namaPihak || '')
    }
    for (const j of jadwalBayaran(u, now, akhirBulanDepan)) {
      if (j.tanpaTempo) {
        belumTerjadwalJumlah += 1
        belumTerjadwalSisa += sisa
      } else if (j.tanggal <= akhirBulanIni) {
        if (cicilan) cicilanBulanIni += j.nominal
        else utangBulanIni += j.nominal
      } else if (j.tanggal <= akhirBulanDepan) {
        if (cicilan) cicilanBulanDepan += j.nominal
        else utangBulanDepan += j.nominal
      }
    }
  }
  const bebanBulanIni = cicilanBulanIni + utangBulanIni
  const bebanBulanDepan = cicilanBulanDepan + utangBulanDepan
  const bulanPenghasilan = bulanPenuh(3)
  const penghasilanRata = bulanPenghasilan.length
    ? Math.round(bulanPenghasilan.reduce((s, mk) => s + ringkasBulan(mk).pemasukan, 0) / bulanPenghasilan.length)
    : null
  const rasioBeban = penghasilanRata && penghasilanRata > 0
    ? bebanBulanIni / penghasilanRata
    : null

  // --- Kendali deskriptif: tagihan tepat waktu + hari tanpa utang baru ---
  let tepat = 0
  let totalBayar = 0
  let lewatTempo = 0
  let utangBaruTerakhir = null
  const enamBulanLalu = isoHari(geserBulan(now, -6))
  for (const u of utangList || []) {
    if (!u || u.deleted) continue
    if (u.arah !== 'piutang') {
      const dibuat = tanggalDariNilai(u.createdAt)
      if (dibuat && dibuat <= now && (!utangBaruTerakhir || dibuat > utangBaruTerakhir)) {
        utangBaruTerakhir = dibuat
      }
      if (Math.max(0, angka(u.sisa)) > 0 && u.tglJatuhTempo && String(u.tglJatuhTempo) < isoHari(now)
        && u.tipe !== 'Cicilan') lewatTempo += 1
    }
    const hariTempo = u.tglJatuhTempo ? Number(String(u.tglJatuhTempo).slice(8, 10)) : null
    if (!hariTempo) continue
    for (const b of u._pembayaran || []) {
      const tgl = String(b?.tanggal || '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || tgl < enamBulanLalu || tgl > isoHari(now)) continue
      totalBayar += 1
      if (Number(tgl.slice(8, 10)) <= hariTempo) tepat += 1
    }
  }
  const hariTanpaUtangBaru = utangBaruTerakhir
    ? Math.floor((now - new Date(utangBaruTerakhir.getFullYear(), utangBaruTerakhir.getMonth(), utangBaruTerakhir.getDate())) / 86400000)
    : null

  return {
    cakupan: {
      dari: bulanPertamaData ? `${bulanPertamaData}-01` : null,
      sampai: tanggalTerakhirData,
      jumlahTransaksi,
    },
    posisi: { saldo, piutang, utang, kekayaanBersih, tren: trenPosisi },
    arus: {
      bulanIni: ringkasBulan(kunciBulan(now)),
      tren: trenArus,
      baseline,
      baselineBulan: bulanBaseline,
      kewajibanBulanIni: sisaAman.kewajibanBulanIni,
      kewajibanBulanDepan: sisaAman.kewajibanBulanDepan,
    },
    ketahanan: {
      tunai: saldo,
      wajibBulanan,
      bulan: danaDaruratBulan,
      periodeWajib: bulanWajib,
      kategoriWajib: wajibKategori,
    },
    beban: {
      cicilanBulanIni,
      utangBulanIni,
      bebanBulanIni,
      cicilanBulanDepan,
      utangBulanDepan,
      bebanBulanDepan,
      penghasilanRata,
      periodePenghasilan: bulanPenghasilan,
      rasio: rasioBeban,
      cicilanKonsumtif,
      konsumtifTerdeteksi,
      belumTerjadwalJumlah,
      belumTerjadwalSisa,
    },
    kendali: {
      tepat,
      totalBayar,
      lewatTempo,
      hariTanpaUtangBaru,
      utangBaruTerakhir: utangBaruTerakhir ? isoHari(utangBaruTerakhir) : null,
    },
  }
}
