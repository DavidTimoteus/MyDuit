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
// Anti-dobel + rantai lanjut: 3/6 sudah ada di Feb, rencana pertama
// berikutnya Mar 4/6, Feb tidak disentuh lagi.
const lanjutLagi = rencanaLanjutan(jan, [jan, { ...masuk.utang, id: 'b' }])
assert.equal(lanjutLagi.utang.tglJatuhTempo, '2027-03-05')
assert.deepEqual(lanjutLagi.utang.rincian.map((r) => r.tenor), ['4/6'])
// Beda jatuh tempo = tagihan beda -> buat baru, tidak masuk yang beda.
const beda = { ...feb, id: 'c', tglJatuhTempo: '2027-02-10' }
assert.equal(rencanaLanjutan(jan, [jan, beda]).tujuanId, null)
// Cicilan terakhir nominal sisa pembulatan.
const lima = { ...jan, rincian: [{ ...linkkk, tenor: '5/6' }] }
assert.equal(rencanaLanjutan(lima, [lima]).utang.rincian[0].nominal, 25535)
console.log('lanjutan installment lulus')

// --- Bug fatal Boss 29 Des 2026: Feb dobel 51.066, rantai berhenti ---
import { rencanaRantai } from './rincian.js'
const janBoss = { id: 'jan', namaPihak: 'Spaylater', arah: 'utang', tipe: 'Utang', total: 233146, sisa: 233146, tglJatuhTempo: '2027-01-05',
  rincian: [
    { nama: 'Paket 3 IOH', nominal: 79000, kelompok: 'BNPL' },
    { nama: 'PDAM-KAB.SUMENEP', nominal: 47334, kelompok: 'BNPL' },
    { nama: 'BPJS Kesehatan', nominal: 35280, kelompok: 'BNPL' },
    { nama: 'by.U 25000', nominal: 22760, kelompok: 'BNPL' },
    { nama: 'New Linkkk 06 - Parfum', nominal: 25533, kelompok: 'Installment', tenor: '2/6', totalInstallment: 153200 },
    { nama: 'Dupa Hio 200 Stik Coklat Wangi 32cm', nominal: 7373, kelompok: 'Installment', tenor: '3/3' },
    { nama: 'Zhyo Vacuum Sealer Nirkabel 60kPa Portable', nominal: 15660, kelompok: 'Installment', tenor: '6/6' },
    { nama: 'Bravhom Pompa Galon', nominal: 206, kelompok: 'Installment', tenor: '3/3' },
  ] }
assert.equal(totalRincian(janBoss.rincian), 233146)
// Feb/Mar existing nominal sudah mencakup cicilan, rincian kosong:
// item masuk TANPA menambah total, rantai sampai Mei 6/6 terakhir 25.535.
const febKosong = { id: 'feb', namaPihak: 'Spaylater', arah: 'utang', tipe: 'Utang', total: 25533, sisa: 25533, tglJatuhTempo: '2027-02-05', rincian: [] }
const marKosong = { id: 'mar', namaPihak: 'Spaylater', arah: 'utang', tipe: 'Utang', total: 25533, sisa: 25533, tglJatuhTempo: '2027-03-05', rincian: [] }
const rantai = rencanaRantai(janBoss, [janBoss, febKosong, marKosong])
assert.deepEqual(rantai.map((r) => [r.utang.tglJatuhTempo, r.utang.total, r.utang.rincian.map((x) => [x.tenor, x.nominal])]), [
  ['2027-02-05', 25533, [['3/6', 25533]]],
  ['2027-03-05', 25533, [['4/6', 25533]]],
  ['2027-04-05', 25533, [['5/6', 25533]]],
  ['2027-05-05', 25535, [['6/6', 25535]]],
])
// Data Boss yang sudah rusak: Feb 51.066 rincian 3/6, Mar 25.533 kosong.
// Simpan ulang Jan menyembuhkan Feb ke 25.533, Mar terisi 4/6 total tetap,
// Apr/Mei terbuat. Idempoten: jalan kedua tidak ada rencana lagi.
const febRusak = { ...febKosong, total: 51066, sisa: 51066,
  rincian: [{ nama: 'New Linkkk 06 - Parfum', nominal: 25533, kelompok: 'Installment', tenor: '3/6' }] }
const sembuh = rencanaRantai(janBoss, [janBoss, febRusak, marKosong])
assert.deepEqual(sembuh.map((r) => [r.utang.tglJatuhTempo, r.utang.total]), [
  ['2027-02-05', 25533], ['2027-03-05', 25533], ['2027-04-05', 25533], ['2027-05-05', 25535],
])
assert.equal(sembuh[0].utang.rincian[0].totalInstallment, 153200, 'total produk diperkaya')
const sesudah = [janBoss, ...sembuh.map((r, i) => ({ ...r.utang, id: r.tujuanId || `baru${i}`, sisa: r.utang.total }))]
assert.deepEqual(rencanaRantai(janBoss, sesudah), [], 'idempoten, tidak dobel lagi')
// Total existing lebih kecil dari rincian: naik hanya sebesar kekurangan.
const febKecil = { ...febKosong, total: 20000, sisa: 20000 }
assert.equal(rencanaRantai(janBoss, [janBoss, febKecil])[0].utang.total, 25533)
console.log('bug fatal rantai installment lulus')
