// Anggaran zero-based + rollover turunan (murni, tanpa Firestore/React,
// tanpa migrasi/format data baru): semua angka dihitung dari anggaran
// per kategori per bulan dan transaksi yang sudah ada.
//
// Definisi (sama persis dengan teks di UI):
// - Belum dialokasikan bulan ini = pemasukan SEJATI tercatat bulan ini
//   (pinjaman masuk/terima piutang bukan pemasukan bebas) dikurangi
//   total batas anggaran bulan ini. Rollover TIDAK dihitung di sini karena
//   uang itu sudah dialokasikan bulan lalu. Bila pemasukan belum tercatat,
//   hasilnya bisa minus dan ditampilkan apa adanya — tidak pernah
//   dikarang dari saldo rekening.
// - Rollover masuk per kategori = sisa tersedia kategori itu di akhir
//   bulan lalu (batas + rollover masuk bulan lalu − terpakai bulan lalu),
//   berantai selama anggaran kategori ada di bulan-bulan berurutan,
//   maksimal 12 bulan ke belakang. Sisa positif menambah jatah bulan ini;
//   kelebihan belanja (overspend) bulan lalu ikut mengurangi jatah bulan
//   ini. Jeda satu bulan tanpa anggaran = mulai bersih (rollover 0),
//   begitu juga kategori baru.
// - Tersedia (available) per kategori = batas bulan ini + rollover masuk
//   − terpakai bulan ini; minus berarti lewat, ditampilkan minus jelas.

import { kelasArus } from '../statistik/analisisKeuangan.js'

export const MAKS_RANTAI_ROLLOVER = 12

function angka(v) {
  const n = Math.round(Number(v) || 0)
  return Number.isFinite(n) ? n : 0
}

function kunciBulan(tahun, bulan) {
  return tahun * 12 + bulan
}

function dariKunci(kunci) {
  return { tahun: Math.floor(kunci / 12), bulan: ((kunci % 12) + 12) % 12 }
}

// Peta batas per kategori per bulan: Map kategoriId -> Map kunciBulan -> batas.
// Dokumen ganda kategori+bulan yang sama: yang pertama menang (pola dedupe
// yang sama dengan BudgetView/sisaAman), yang terhapus diabaikan.
function petaBatas(budgets) {
  const peta = new Map()
  for (const b of budgets || []) {
    if (!b || b.deleted || !b.kategoriId) continue
    const bulan = Number(b.bulan)
    const tahun = Number(b.tahun)
    if (!Number.isInteger(bulan) || bulan < 0 || bulan > 11) continue
    if (!Number.isInteger(tahun)) continue
    if (!peta.has(b.kategoriId)) peta.set(b.kategoriId, new Map())
    const perBulan = peta.get(b.kategoriId)
    const kunci = kunciBulan(tahun, bulan)
    if (!perBulan.has(kunci)) perBulan.set(kunci, Math.max(0, angka(b.limitNominal)))
  }
  return peta
}

// Bulan paling awal yang transaksinya perlu dimuat untuk menghitung
// rollover ke bulan tujuan, atau null bila tidak ada kategori beranggaran
// bulan tujuan yang juga beranggaran bulan lalu (rollover semua 0).
export function bulanAwalRantai(budgets, bulan, tahun, maksRantai = MAKS_RANTAI_ROLLOVER) {
  const peta = petaBatas(budgets)
  const kunciTujuan = kunciBulan(tahun, bulan)
  let awal = null
  for (const perBulan of peta.values()) {
    if (!perBulan.has(kunciTujuan)) continue
    let kunci = kunciTujuan - 1
    let langkah = 0
    while (perBulan.has(kunci) && langkah < maksRantai) {
      if (awal === null || kunci < awal) awal = kunci
      kunci -= 1
      langkah += 1
    }
  }
  return awal === null ? null : dariKunci(awal)
}

// Rollover masuk ke bulan tujuan per kategori yang beranggaran bulan itu.
// transaksiRiwayat cukup memuat bulan-bulan rantai (lihat bulanAwalRantai);
// transaksi di luar rantai/bukan pengeluaran/tanpa kategori diabaikan.
export function hitungRolloverMasuk({
  budgets = [],
  transaksiRiwayat = [],
  bulan,
  tahun,
  maksRantai = MAKS_RANTAI_ROLLOVER,
} = {}) {
  const peta = petaBatas(budgets)
  const kunciTujuan = kunciBulan(tahun, bulan)

  // Terpakai per kategori per bulan dari transaksi pengeluaran berkategori.
  const terpakai = new Map()
  for (const t of transaksiRiwayat || []) {
    if (!t || t.deleted || t.jenis !== 'pengeluaran' || !t.kategoriId) continue
    const tanggal = String(t.tanggal || '')
    const cocok = /^(\d{4})-(\d{2})-\d{2}/.exec(tanggal)
    if (!cocok) continue
    const kunci = kunciBulan(Number(cocok[1]), Number(cocok[2]) - 1)
    if (kunci >= kunciTujuan) continue
    if (!terpakai.has(t.kategoriId)) terpakai.set(t.kategoriId, new Map())
    const perBulan = terpakai.get(t.kategoriId)
    perBulan.set(kunci, (perBulan.get(kunci) || 0) + Math.max(0, angka(t.jumlah)))
  }

  const perKategori = {}
  let total = 0
  for (const [kategoriId, perBulan] of peta) {
    if (!perBulan.has(kunciTujuan)) continue
    // Kumpulkan rantai bulan berurutan sebelum bulan tujuan, lalu hitung
    // maju dari yang paling awal (rollover masuk bulan awal rantai = 0).
    const rantai = []
    let kunci = kunciTujuan - 1
    while (perBulan.has(kunci) && rantai.length < maksRantai) {
      rantai.push(kunci)
      kunci -= 1
    }
    rantai.reverse()
    let sisa = 0
    for (const k of rantai) {
      const pakai = terpakai.get(kategoriId)?.get(k) || 0
      sisa = perBulan.get(k) + sisa - pakai
    }
    perKategori[kategoriId] = rantai.length ? sisa : 0
    total += perKategori[kategoriId]
  }
  return { perKategori, total }
}

// Tersedia satu kategori bulan ini + persen terhadap jatah efektif
// (batas + rollover). Jatah efektif <= 0 dengan sisa minus = lewat penuh.
export function sisaKategori({ limitNominal = 0, rollover = 0, terpakai = 0 } = {}) {
  const batas = Math.max(0, angka(limitNominal))
  const masuk = angka(rollover)
  const pakai = Math.max(0, angka(terpakai))
  const jatahEfektif = batas + masuk
  const tersedia = jatahEfektif - pakai
  const persen = jatahEfektif > 0
    ? Math.min(999, Math.round((pakai / jatahEfektif) * 100))
    : (tersedia < 0 ? 100 : 0)
  return { jatahEfektif, tersedia, persen, lewat: tersedia < 0 }
}

// Ringkasan zero-based bulan tujuan. list = anggaran bulan itu yang sudah
// dilengkapi rollover + terpakai per kategori.
export function hitungZeroBased({ pemasukan = 0, list = [] } = {}) {
  const masuk = Math.max(0, angka(pemasukan))
  let totalLimit = 0
  let totalRollover = 0
  let totalTerpakai = 0
  for (const b of list || []) {
    if (!b) continue
    totalLimit += Math.max(0, angka(b.limitNominal))
    totalRollover += angka(b.rollover)
    totalTerpakai += Math.max(0, angka(b.terpakai))
  }
  const jatahEfektif = totalLimit + totalRollover
  const belumDialokasikan = masuk - totalLimit
  return {
    pemasukan: masuk,
    adaPemasukan: masuk > 0,
    adaAnggaran: (list || []).length > 0,
    totalLimit,
    totalRollover,
    jatahEfektif,
    totalTerpakai,
    sisaTersedia: jatahEfektif - totalTerpakai,
    belumDialokasikan,
    kelebihanAlokasi: Math.max(0, -belumDialokasikan),
  }
}


// Pemasukan/pengeluaran sejati untuk zero-based (audit 12 Des 2026):
// pinjaman masuk dan terima piutang BUKAN pemasukan bebas alokasi,
// bayar utang/beri piutang bukan pengeluaran konsumsi. Kelasnya
// kelasArus yang sama dengan Analisis/Statistik.
export function ringkasArusSejati(transaksi, namaKategori = () => '') {
  let pemasukan = 0
  let pengeluaran = 0
  let neracaMasuk = 0
  let neracaKeluar = 0
  for (const t of transaksi || []) {
    const kelas = kelasArus(t, namaKategori(t))
    if (!kelas) continue
    const n = Math.abs(angka(t.jumlah))
    if (kelas === 'pemasukan') pemasukan += n
    else if (kelas === 'konsumsi' || kelas === 'biaya') pengeluaran += n
    else if (t.jenis === 'pemasukan') neracaMasuk += n
    else if (t.jenis === 'pengeluaran') neracaKeluar += n
  }
  return { pemasukan, pengeluaran, neracaMasuk, neracaKeluar }
}
