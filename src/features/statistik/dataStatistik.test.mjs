// Tes jalur Supabase Statistik: saring baris lokal per rentang, buang
// soft-delete, urut terbaru dulu, hormati batas (setara query Firestore lama).
import assert from 'node:assert/strict'
import { ambilTransaksiStatistik, saringTransaksiStatistik } from './dataStatistik.js'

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

console.log(`dataStatistik: ${lulus} tes lulus`)
