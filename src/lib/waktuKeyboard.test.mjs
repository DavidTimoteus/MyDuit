// Tes logika keyboard pemilih jam (murni, tanpa browser).
import assert from 'node:assert/strict'
import { nilaiBerikut } from './waktuKeyboard.js'

const JAM = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MENIT = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))
let lulus = 0
function cek(nama, fn) {
  try {
    fn()
    lulus += 1
    console.log(`  ok    ${nama}`)
  } catch (e) {
    console.log(`  GAGAL ${nama}: ${e.message}`)
    throw e
  }
}

await cek('geser +1 biasa', () => {
  assert.equal(nilaiBerikut(JAM, '07', 1), '08')
  assert.equal(nilaiBerikut(MENIT, '30', 1), '31')
})

await cek('geser -1 biasa', () => {
  assert.equal(nilaiBerikut(JAM, '07', -1), '06')
  assert.equal(nilaiBerikut(MENIT, '30', -1), '29')
})

await cek('membungkus di ujung (23+1=00, 00-1=23, 59+1=00, 00-1=59)', () => {
  assert.equal(nilaiBerikut(JAM, '23', 1), '00')
  assert.equal(nilaiBerikut(JAM, '00', -1), '23')
  assert.equal(nilaiBerikut(MENIT, '59', 1), '00')
  assert.equal(nilaiBerikut(MENIT, '00', -1), '59')
})

await cek('nilai aktif kosong: +1 ke awal, -1 ke akhir', () => {
  assert.equal(nilaiBerikut(JAM, '', 1), '00')
  assert.equal(nilaiBerikut(JAM, '', -1), '23')
  assert.equal(nilaiBerikut(JAM, 'xx', 1), '00')
})

await cek('daftar kosong/tidak valid mengembalikan aktif apa adanya', () => {
  assert.equal(nilaiBerikut([], '07', 1), '07')
  assert.equal(nilaiBerikut(null, '07', 1), '07')
})

console.log(`waktuKeyboard: OK (${lulus} cek lulus)`)
