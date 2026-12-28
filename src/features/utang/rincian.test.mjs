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

// --- Lanjutan Installment otomatis (Boss 28 Des 2026) ---
import { nominalCicilan, itemLanjutan, rencanaLanjutan, jatuhTempoBulanDepan } from './rincian.js'
// Pembagian: 153.200/6 = 25.533 x5, terakhir 25.535, total pas.
assert.deepEqual([1,2,3,4,5,6].map((ke) => nominalCicilan(153200, 6, ke)),
  [25533, 25533, 25533, 25533, 25533, 25535])
const linkkk = { nama: 'New Linkkk 06 - Parfum', nominal: 25533, kelompok: 'Installment', tenor: '2/6', totalInstallment: 153200 }
assert.deepEqual(itemLanjutan(linkkk), { ...linkkk, tenor: '3/6', status: '' })
assert.equal(itemLanjutan({ ...linkkk, tenor: '6/6' }), null, 'full berhenti')
assert.equal(itemLanjutan({ nama: 'BPJS', nominal: 35280, kelompok: 'BNPL' }), null, 'BNPL tanpa lanjutan')
assert.equal(jatuhTempoBulanDepan('2027-01-05'), '2027-02-05')
assert.equal(jatuhTempoBulanDepan('2027-01-31'), '2027-02-28')
const jan = { id: 'a', namaPihak: 'Spaylater', arah: 'utang', tipe: 'Utang', total: 60913, sisa: 60913, tglJatuhTempo: '2027-01-05',
  rincian: [{ nama: 'BPJS Kesehatan', nominal: 35280, kelompok: 'BNPL' }, linkkk] }
// Belum ada bulan depan -> buat utang baru hanya item lanjutan.
const buat = rencanaLanjutan(jan, [jan])
assert.equal(buat.tujuanId, null)
assert.equal(buat.utang.tglJatuhTempo, '2027-02-05')
assert.deepEqual(buat.utang.rincian.map((r) => [r.tenor, r.nominal]), [['3/6', 25533]])
assert.equal(buat.utang.total, 25533)
// Sudah ada jatuh tempo sama -> masuk rincian existing, total naik.
const feb = { id: 'b', namaPihak: 'Spaylater', arah: 'utang', tipe: 'Utang', total: 10000, sisa: 10000, tglJatuhTempo: '2027-02-05',
  rincian: [{ nama: 'Paket 3 IOH', nominal: 10000, kelompok: 'BNPL' }] }
const masuk = rencanaLanjutan(jan, [jan, feb])
assert.equal(masuk.tujuanId, 'b')
assert.equal(masuk.utang.total, 35533)
assert.equal(masuk.utang.rincian.length, 2)
// Anti-dobel: jalan lagi, item 3/6 sudah ada -> null.
assert.equal(rencanaLanjutan(jan, [jan, { ...masuk.utang, id: 'b' }]), null)
// Beda jatuh tempo = tagihan beda -> buat baru, tidak masuk yang beda.
const beda = { ...feb, id: 'c', tglJatuhTempo: '2027-02-10' }
assert.equal(rencanaLanjutan(jan, [jan, beda]).tujuanId, null)
// Cicilan terakhir nominal sisa pembulatan.
const lima = { ...jan, rincian: [{ ...linkkk, tenor: '5/6' }] }
assert.equal(rencanaLanjutan(lima, [lima]).utang.rincian[0].nominal, 25535)
console.log('lanjutan installment lulus')
