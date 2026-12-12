// Tes jalur Supabase Statistik: saring baris lokal per rentang, buang
// soft-delete, urut terbaru dulu, hormati batas (setara query Firestore lama).
import assert from 'node:assert/strict'
import { ambilTransaksiStatistik, rentangBandingSetara, ringkasStatistik, saringTransaksiStatistik } from './dataStatistik.js'

const baris = (id, tanggal, extra = {}) => ({
  id, jenis: 'pengeluaran', jumlah: 1000, akun_id: 'a1', kategori_id: 'k1',
  tanggal, jam: '08:00', catatan: '', version: 1, ...extra,
})
const data = [
  baris('t1', '2026-11-05'),
  baris('t2', '2026-11-20', { jam: '09:00' }),
  baris('t3', '2026-11-20', { jam: '07:00' }),
  baris('t4', '2026-10-31'),
  baris('t5', '2026-11-10', { deleted_at: '2026-11-11T00:00:00Z' }),
  baris('t6', '2026-11-12', { deleted: true }),
  null,
]

let lulus = 0
async function cek(nama, fn) {
  await fn()
  lulus += 1
  console.log(`  ok    ${nama}`)
}

await cek('rentang bulan: hanya dalam rentang, tanpa soft-delete, terbaru dulu', () => {
  const hasil = saringTransaksiStatistik(data, { start: '2026-11-01', end: '2026-11-30' })
  assert.deepEqual(hasil.map((t) => t.id), ['t2', 't3', 't1'])
  assert.equal(hasil[0].akunId, 'a1')
  assert.equal(hasil[0].kategoriId, 'k1')
})

await cek('tanpa rentang (streak): semua aktif, batas memotong yang terlama', () => {
  const hasil = saringTransaksiStatistik(data, { batas: 2 })
  assert.deepEqual(hasil.map((t) => t.id), ['t2', 't3'])
})

await cek('ambilTransaksiStatistik memakai daftar suntikan (jalur Supabase)', async () => {
  const hasil = await ambilTransaksiStatistik('uid-x', { start: '2026-11-01', end: '2026-11-30' }, {
    daftar: async (tabel) => {
      assert.equal(tabel, 'transaksi')
      return data
    },
  })
  assert.deepEqual(hasil.map((t) => t.id), ['t2', 't3', 't1'])
})

await cek('daftar kosong menghasilkan array kosong, bukan error', async () => {
  assert.deepEqual(await ambilTransaksiStatistik('uid-x', {}, { daftar: async () => [] }), [])
  assert.deepEqual(saringTransaksiStatistik(null), [])
})

await cek('audit statistik: bayar cicilan 1,5jt bukan pengeluaran, neraca terpisah', () => {
  const r = ringkasStatistik([
    { jenis: 'pemasukan', kategoriId: 'kGaji', kategoriNama: 'Gaji', jumlah: 10000000, tanggal: '2026-12-01' },
    { jenis: 'pengeluaran', kategoriId: 'kMakan', kategoriNama: 'Makanan', jumlah: 2000000, tanggal: '2026-12-02' },
    { jenis: 'pengeluaran', kategoriId: 'kCicilan', kategoriNama: 'Cicilan', jumlah: 1500000, tanggal: '2026-12-03', utangId: 'u1' },
    { jenis: 'pemasukan', kategoriId: 'kPiutang', kategoriNama: 'Piutang', jumlah: 500000, tanggal: '2026-12-04', catatan: 'Terima piutang Teman' },
    { jenis: 'pengeluaran', kategoriId: 'kBunga', kategoriNama: 'Bunga', jumlah: 100000, tanggal: '2026-12-05' },
  ], { katById: { kGaji: 'Gaji', kMakan: 'Makanan', kCicilan: 'Cicilan', kPiutang: 'Piutang', kBunga: 'Bunga' } })
  assert.equal(r.in_, 10000000)
  assert.equal(r.out, 2100000)
  assert.equal(r.neracaKeluar, 1500000)
  assert.equal(r.neracaMasuk, 500000)
  assert.equal(r.arus.konsumsi, 2000000)
  assert.equal(r.arus.biaya, 100000)
  assert.equal(r.pengeluaran.some((k) => k.nama === 'Cicilan'), false)
  assert.equal(r.harian['2026-12-03'], undefined)
})

await cek('audit tren: banding setara hari-ke-hari bulan berjalan', () => {
  const r = rentangBandingSetara({ mode: 'bulanan', bulan: 11, tahun: 2026, now: new Date(2026, 11, 12) })
  assert.deepEqual(r, { start: '2026-11-01', end: '2026-11-12', batasKini: '2026-12-12', hari: 12 })
  const lampau = rentangBandingSetara({ mode: 'bulanan', bulan: 10, tahun: 2026, now: new Date(2026, 11, 12) })
  assert.deepEqual(lampau, { start: '2026-10-01', end: '2026-10-31', batasKini: null, hari: null })
  const tahunan = rentangBandingSetara({ mode: 'tahunan', bulan: 11, tahun: 2026, now: new Date(2026, 11, 12) })
  assert.equal(tahunan.end, '2025-12-12')
  assert.equal(tahunan.batasKini, '2026-12-12')
})

console.log(`dataStatistik: ${lulus} tes lulus`)
