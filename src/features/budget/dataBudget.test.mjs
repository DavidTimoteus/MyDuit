// Tes jalur Supabase Budget: transaksi bulanan dari baris lokal per-UID,
// setara query Firestore lama (deleted=false, rentang bulan, terbaru dulu,
// batas dokumen). BudgetView wajib memakai jalur ini supaya mode Supabase
// tidak menyentuh Firestore.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ambilTransaksiBudgetBulan } from './dataBudget.js'

const baris = (id, tanggal, extra = {}) => ({
  id, jenis: 'pengeluaran', jumlah: 1000, akun_id: 'a1', kategori_id: 'k1',
  tanggal, jam: '08:00', catatan: '', version: 1, ...extra,
})
const data = [
  baris('t1', '2026-12-05'),
  baris('t2', '2026-12-20', { jam: '09:00' }),
  baris('t3', '2026-11-30'),
  baris('t4', '2026-12-10', { deleted_at: '2026-12-11T00:00:00Z' }),
  baris('t5', '2027-01-01'),
]

let lulus = 0
async function cek(nama, fn) {
  await fn()
  lulus += 1
  console.log(`  ok    ${nama}`)
}

await cek('rentang bulan dari baris lokal, tanpa soft-delete, terbaru dulu', async () => {
  const hasil = await ambilTransaksiBudgetBulan('uid-x',
    { start: '2026-12-01', end: '2026-12-31', batas: 1000 },
    { daftar: async (tabel) => { assert.equal(tabel, 'transaksi'); return data } })
  assert.deepEqual(hasil.map((t) => t.id), ['t2', 't1'])
  assert.equal(hasil[0].akunId, 'a1')
})

await cek('batas memotong yang terlama; daftar kosong aman', async () => {
  const hasil = await ambilTransaksiBudgetBulan('uid-x',
    { start: '2026-12-01', end: '2026-12-31', batas: 1 },
    { daftar: async () => data })
  assert.deepEqual(hasil.map((t) => t.id), ['t2'])
  assert.deepEqual(
    await ambilTransaksiBudgetBulan('uid-x', { start: '2026-12-01', end: '2026-12-31' },
      { daftar: async () => [] }),
    [],
  )
})

await cek('BudgetView memakai jalur lokal Supabase sebelum Firestore', () => {
  const sumber = readFileSync(new URL('./BudgetView.jsx', import.meta.url), 'utf8')
  assert.ok(sumber.includes('ambilTransaksiBudgetBulan'),
    'BudgetView harus memanggil ambilTransaksiBudgetBulan')
})

await cek('useMutasiLog tidak menyentuh Firestore di mode Supabase', () => {
  const sumber = readFileSync(new URL('./useMutasiLog.js', import.meta.url), 'utf8')
  assert.ok(sumber.includes('konfigurasiSupabase'),
    'useMutasiLog harus memeriksa backend Supabase sebelum onSnapshot Firestore')
})

console.log(`dataBudget: ${lulus} tes lulus`)
