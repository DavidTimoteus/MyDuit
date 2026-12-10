import assert from 'node:assert/strict'
import { opsiAkunSaldo, previewSaldo } from './saldoAkun.js'

const opsi = opsiAkunSaldo([
  { id: 'a', nama: 'Go-Pay', saldo: 100000 },
  { id: 'b', nama: 'Krom', saldo: 500000 },
], 229689)
assert.equal(opsi[0].label, 'Go-Pay')
assert.equal(opsi[0].disabled, true)
assert.equal(opsi[0].sublabel, undefined, 'tanpa preview di dropdown')
assert.equal(opsi[1].disabled, false)
assert.deepEqual(previewSaldo({ saldo: 500000 }, 229689), { tersedia: 500000, nominal: 229689, sisa: 270311, kurang: false })
assert.equal(previewSaldo({ saldo: 100 }, 200).kurang, true)
assert.equal(previewSaldo({ saldo: 500000 }, 0), null)
assert.equal(previewSaldo(null, 100), null)
console.log('saldoAkun: 6/6 ok')
