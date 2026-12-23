import assert from 'node:assert'
import { normalisasiRincian, totalRincian, kelompokRincian } from './rincian.js'

// Kasus persis Boss: Spaylater Rp154.146, 7 item BNPL + Installment.
const spaylater = [
  { nama: 'BPJS Kesehatan', nominal: 35280, kelompok: 'BNPL' },
  { nama: 'KAB. SUMENEP', nominal: 47334, kelompok: 'BNPL' },
  { nama: 'by.U 25.000', nominal: 22760, kelompok: 'BNPL' },
  { nama: 'NEW LINKKK 06', nominal: 25533, kelompok: 'Installment', tenor: '[2/6]' },
  { nama: 'BRAVHOM Pompa Galon', nominal: 206, kelompok: 'Installment', tenor: '[3/3]', status: 'Partial Refunded' },
  { nama: 'Dupa Hio', nominal: 7373, kelompok: 'Installment', tenor: '[3/3]' },
  { nama: 'ZHYO Vacuum Sealer', nominal: 15660, kelompok: 'Installment', tenor: '[6/6]' },
]
assert.equal(totalRincian(spaylater), 154146, 'total rincian cocok total utang')
assert.notEqual(totalRincian(spaylater.slice(1)), 154146, 'selisih terdeteksi')
const grup = kelompokRincian(spaylater)
assert.deepEqual(grup.map((g) => [g.nama, g.items.length, g.subtotal]),
  [['BNPL', 3, 105374], ['Installment', 4, 48772]])
assert.deepEqual(normalisasiRincian([{ nama: '  ', nominal: 5 }, { nama: 'X', nominal: -1 }, null]), [])
assert.equal(normalisasiRincian('bukan array').length, 0)
console.log('rincian.test.mjs lulus')
