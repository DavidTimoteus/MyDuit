import assert from 'node:assert/strict'
import { opsiAkunSaldo } from './saldoAkun.js'

const opsi = opsiAkunSaldo([
  { id: 'a', nama: 'Go-Pay', saldo: 100000 },
  { id: 'b', nama: 'Krom', saldo: 500000 },
], 229689)
assert.equal(opsi[0].label, 'Go-Pay')
assert.equal(opsi[0].disabled, true)
assert.equal(opsi[0].sublabel, undefined)
assert.equal(opsi[1].disabled, false)
assert.equal(opsi[1].sublabel, 'Saldo Rp500.000 − bayar Rp229.689 = sisa Rp270.311')
assert.equal(opsiAkunSaldo([{ id: 'b', nama: 'Krom', saldo: 500000 }], 0)[0].sublabel, undefined)
console.log('saldoAkun: 6/6 ok')
