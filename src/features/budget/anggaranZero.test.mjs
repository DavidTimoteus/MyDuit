// Uji hitungan anggaran zero-based + rollover turunan (murni, tanpa data
// baru): belum dialokasikan, rollover positif/overspend/berantai/jeda,
// kategori baru/dihapus, tanpa anggaran/pemasukan, batas nol, pergantian
// tahun. Jalankan: node src/features/budget/anggaranZero.test.mjs
import assert from 'node:assert/strict'
import {
  MAKS_RANTAI_ROLLOVER,
  bulanAwalRantai,
  hitungRolloverMasuk,
  hitungZeroBased,
  ringkasArusSejati,
  sisaKategori,
} from './anggaranZero.js'

let total = 0
function cek(nama, fn) {
  total++
  try {
    fn()
    console.log(`  ok    ${nama}`)
  } catch (e) {
    console.log(`  GAGAL ${nama}: ${e.message}`)
    process.exitCode = 1
  }
}

const budget = (kategoriId, limitNominal, bulan, tahun, extra = {}) =>
  ({ id: `${kategoriId}-${tahun}-${bulan}`, kategoriId, limitNominal, bulan, tahun, deleted: false, ...extra })
const keluar = (kategoriId, jumlah, tanggal, extra = {}) =>
  ({ id: `${kategoriId}-${tanggal}-${jumlah}`, kategoriId, jumlah, jenis: 'pengeluaran', tanggal, deleted: false, ...extra })

// Tujuan: Desember 2026 (bulan 11). Bulan lalu November (bulan 10).
cek('rollover positif: sisa bulan lalu bergeser penuh', () => {
  const r = hitungRolloverMasuk({
    budgets: [budget('k1', 2000000, 10, 2026), budget('k1', 2000000, 11, 2026)],
    transaksiRiwayat: [keluar('k1', 75000, '2026-11-08')],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, 1925000)
  assert.equal(r.total, 1925000)
})

cek('overspend bulan lalu mengurangi jatah bulan ini (rollover negatif)', () => {
  const r = hitungRolloverMasuk({
    budgets: [budget('k1', 500000, 10, 2026), budget('k1', 500000, 11, 2026)],
    transaksiRiwayat: [keluar('k1', 800000, '2026-11-20')],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, -300000)
  const s = sisaKategori({ limitNominal: 500000, rollover: r.perKategori.k1, terpakai: 0 })
  assert.equal(s.jatahEfektif, 200000)
  assert.equal(s.tersedia, 200000)
  assert.equal(s.lewat, false)
})

cek('berantai: sisa tersedia bulan lalu (termasuk rollover-nya) yang bergeser', () => {
  // Okt: batas 1jt, pakai 0 -> sisa 1jt. Nov: batas 1jt + rollover 1jt,
  // pakai 500rb -> tersedia 1,5jt. Des rollover harus 1,5jt, bukan 500rb.
  const r = hitungRolloverMasuk({
    budgets: [
      budget('k1', 1000000, 9, 2026),
      budget('k1', 1000000, 10, 2026),
      budget('k1', 1000000, 11, 2026),
    ],
    transaksiRiwayat: [keluar('k1', 500000, '2026-11-10')],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, 1500000)
})

cek('jeda sebulan tanpa anggaran = mulai bersih', () => {
  const r = hitungRolloverMasuk({
    budgets: [budget('k1', 1000000, 9, 2026), budget('k1', 1000000, 11, 2026)],
    transaksiRiwayat: [],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, 0)
})

cek('kategori baru bulan ini: rollover 0; kategori tanpa anggaran bulan ini tidak ikut', () => {
  const r = hitungRolloverMasuk({
    budgets: [
      budget('kBaru', 300000, 11, 2026),
      budget('kLama', 300000, 10, 2026),
    ],
    transaksiRiwayat: [],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.kBaru, 0)
  assert.equal('kLama' in r.perKategori, false)
  assert.equal(r.total, 0)
})

cek('anggaran bulan lalu terhapus = jeda; transaksi terhapus/bukan pengeluaran diabaikan', () => {
  const r = hitungRolloverMasuk({
    budgets: [
      budget('k1', 1000000, 10, 2026, { deleted: true }),
      budget('k1', 1000000, 11, 2026),
      budget('k2', 1000000, 10, 2026),
      budget('k2', 1000000, 11, 2026),
    ],
    transaksiRiwayat: [
      keluar('k2', 400000, '2026-11-05', { deleted: true }),
      keluar('k2', 900000, '2026-11-06', { jenis: 'pemasukan' }),
      keluar('k2', 100000, '2026-11-07'),
      keluar('', 500000, '2026-11-07'),
      keluar('k2', 700000, '2026-12-01'),
    ],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, 0)
  assert.equal(r.perKategori.k2, 900000)
})

cek('pergantian tahun: Desember -> Januari rollover tetap nyambung', () => {
  const r = hitungRolloverMasuk({
    budgets: [budget('k1', 1000000, 11, 2026), budget('k1', 1000000, 0, 2027)],
    transaksiRiwayat: [keluar('k1', 250000, '2026-12-15')],
    bulan: 0, tahun: 2027,
  })
  assert.equal(r.perKategori.k1, 750000)
})

cek('rantai dibatasi 12 bulan ke belakang', () => {
  const budgets = []
  // Anggaran tiap bulan Jan 2025 s.d. Des 2026, batas 100rb, tanpa belanja.
  for (let i = 0; i < 24; i++) {
    budgets.push(budget('k1', 100000, i % 12, 2025 + Math.floor(i / 12)))
  }
  const r = hitungRolloverMasuk({ budgets, transaksiRiwayat: [], bulan: 11, tahun: 2026 })
  assert.equal(r.perKategori.k1, MAKS_RANTAI_ROLLOVER * 100000)
})

cek('dokumen anggaran ganda kategori+bulan tidak menggandakan batas', () => {
  const r = hitungRolloverMasuk({
    budgets: [
      budget('k1', 1000000, 10, 2026),
      { ...budget('k1', 1000000, 10, 2026), id: 'duplikat' },
      budget('k1', 1000000, 11, 2026),
    ],
    transaksiRiwayat: [],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, 1000000)
})

cek('batas nol bulan lalu + belanja = rollover negatif penuh', () => {
  const r = hitungRolloverMasuk({
    budgets: [budget('k1', 0, 10, 2026), budget('k1', 500000, 11, 2026)],
    transaksiRiwayat: [keluar('k1', 200000, '2026-11-03')],
    bulan: 11, tahun: 2026,
  })
  assert.equal(r.perKategori.k1, -200000)
})

cek('bulanAwalRantai: awal rantai terpanjang; null bila tidak ada rollover', () => {
  const budgets = [
    budget('k1', 1, 9, 2026), budget('k1', 1, 10, 2026), budget('k1', 1, 11, 2026),
    budget('k2', 1, 11, 2026),
  ]
  assert.deepEqual(bulanAwalRantai(budgets, 11, 2026), { bulan: 9, tahun: 2026 })
  assert.equal(bulanAwalRantai([budget('k2', 1, 11, 2026)], 11, 2026), null)
  assert.equal(bulanAwalRantai([], 11, 2026), null)
})

cek('zero-based: belum dialokasikan = pemasukan - total batas (rollover tidak ikut)', () => {
  const z = hitungZeroBased({
    pemasukan: 12500000,
    list: [
      { limitNominal: 2000000, rollover: 1925000, terpakai: 450000 },
      { limitNominal: 4500000, rollover: 2465000, terpakai: 1750000 },
    ],
  })
  assert.equal(z.totalLimit, 6500000)
  assert.equal(z.totalRollover, 4390000)
  assert.equal(z.jatahEfektif, 10890000)
  assert.equal(z.sisaTersedia, 10890000 - 2200000)
  assert.equal(z.belumDialokasikan, 6000000)
  assert.equal(z.kelebihanAlokasi, 0)
})

cek('zero-based tanpa pemasukan tercatat: minus apa adanya, tidak dikarang dari saldo', () => {
  const z = hitungZeroBased({ pemasukan: 0, list: [{ limitNominal: 2000000, rollover: 0, terpakai: 0 }] })
  assert.equal(z.belumDialokasikan, -2000000)
  assert.equal(z.kelebihanAlokasi, 2000000)
  assert.equal(z.adaPemasukan, false)
})

cek('zero-based tanpa anggaran: semua pemasukan belum dialokasikan', () => {
  const z = hitungZeroBased({ pemasukan: 5000000, list: [] })
  assert.equal(z.belumDialokasikan, 5000000)
  assert.equal(z.adaAnggaran, false)
  assert.equal(z.sisaTersedia, 0)
})

cek('zero-based kosong total: nol semua, tanpa NaN', () => {
  const z = hitungZeroBased({})
  assert.deepEqual(
    [z.belumDialokasikan, z.jatahEfektif, z.sisaTersedia, z.totalRollover],
    [0, 0, 0, 0],
  )
})

cek('sisaKategori: tersedia minus jelas + persen terhadap jatah efektif', () => {
  const s = sisaKategori({ limitNominal: 500000, rollover: 0, terpakai: 1750000 })
  assert.equal(s.tersedia, -1250000)
  assert.equal(s.lewat, true)
  assert.equal(s.persen, 350)
  const nol = sisaKategori({ limitNominal: 0, rollover: -100000, terpakai: 0 })
  assert.equal(nol.tersedia, -100000)
  assert.equal(nol.lewat, true)
  assert.equal(nol.persen, 100)
  const aman = sisaKategori({ limitNominal: 0, rollover: 0, terpakai: 0 })
  assert.deepEqual([aman.tersedia, aman.persen, aman.lewat], [0, 0, false])
})

cek('audit zero-based: pinjaman 2jt bukan pemasukan bebas alokasi', () => {
  const arus = ringkasArusSejati([
    { jenis: 'pemasukan', kategoriId: 'kGaji', jumlah: 5000000, tanggal: '2026-12-01' },
    { jenis: 'pemasukan', kategoriId: 'kPinjaman', jumlah: 2000000, tanggal: '2026-12-02', catatan: 'Terima pinjaman Bank' },
    { jenis: 'pemasukan', kategoriId: 'kPiutang', jumlah: 300000, tanggal: '2026-12-03', catatan: 'Terima piutang Teman' },
    { jenis: 'pengeluaran', kategoriId: 'kMakan', jumlah: 1000000, tanggal: '2026-12-04' },
    { jenis: 'pengeluaran', kategoriId: 'kCicilan', jumlah: 800000, tanggal: '2026-12-05', utangId: 'u1' },
  ], (t) => ({ kGaji: 'Gaji', kPinjaman: 'Pinjaman', kPiutang: 'Piutang', kMakan: 'Makanan', kCicilan: 'Cicilan' })[t.kategoriId] || '')
  assert.equal(arus.pemasukan, 5000000)
  assert.equal(arus.pengeluaran, 1000000)
  assert.equal(arus.neracaMasuk, 2300000)
  assert.equal(arus.neracaKeluar, 800000)
  const z = hitungZeroBased({ pemasukan: arus.pemasukan, list: [{ limitNominal: 4000000, rollover: 0, terpakai: 0 }] })
  assert.equal(z.belumDialokasikan, 1000000)
})

console.log(`\n${process.exitCode ? 'GAGAL' : 'LULUS'}: ${total} cek anggaran zero-based + rollover`)
