// Tes impor mutasi CSV: contoh format bank Indonesia buatan (pemisah,
// kop/footer bank, nominal Indonesia & internasional, tanggal Indonesia
// & ISO, debit/kredit, DB/CR), duplikat, kategori aturan lokal, dan
// rencana urutan aman saldo. Jalankan: npm run test:impor-csv
import assert from 'node:assert/strict'

const store = {}
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v) },
  removeItem: (k) => { delete store[k] },
}
globalThis.window = { dispatchEvent: () => true, addEventListener: () => {} }

const {
  deteksiPemisah, parseMutasiCsv, parseNominalCsv, parseTanggalCsv,
  rencanaImpor, tandaiDuplikat, tebakKategoriId, tokenisasiCsv,
} = await import('./imporCsv.js')

// Tokenizer: kutip berisi pemisah + kutip ganda.
assert.deepEqual(
  tokenisasiCsv('a,"b,c","d""e"\r\n1,2,3', ','),
  [['a', 'b,c', 'd"e'], ['1', '2', '3']],
)

// Nominal: Indonesia, internasional, DB/CR, kurung, Rp, sen dibulatkan.
assert.deepEqual(parseNominalCsv('1.234.567,89'), { nilai: 1234568, tanda: null })
assert.deepEqual(parseNominalCsv('1,234,567.89'), { nilai: 1234568, tanda: null })
assert.deepEqual(parseNominalCsv('50.000,00 DB'), { nilai: 50000, tanda: 'DB' })
assert.deepEqual(parseNominalCsv('Rp 75.000'), { nilai: 75000, tanda: null })
assert.deepEqual(parseNominalCsv('(25.000)'), { nilai: -25000, tanda: null })
assert.deepEqual(parseNominalCsv('-10.500,50'), { nilai: -10501, tanda: null })
assert.equal(parseNominalCsv('0,00'), null)
assert.equal(parseNominalCsv(''), null)
assert.equal(parseNominalCsv('-'), null)

// Tanggal: Indonesia, ISO, nama bulan, jam; tanggal mustahil ditolak.
assert.deepEqual(parseTanggalCsv('05/12/2026'), { tanggal: '2026-12-05', jam: '' })
assert.deepEqual(parseTanggalCsv('2026-12-05 14:30:00'), { tanggal: '2026-12-05', jam: '14:30' })
assert.deepEqual(parseTanggalCsv('5 Des 2026'), { tanggal: '2026-12-05', jam: '' })
assert.deepEqual(parseTanggalCsv('05-12-26'), { tanggal: '2026-12-05', jam: '' })
assert.equal(parseTanggalCsv('31/02/2026'), null)
assert.equal(parseTanggalCsv('Saldo Akhir'), null)

// Format BRI-like: kop bank, debit/kredit terpisah, footer.
const bri = [
  'PT BANK RAKYAT INDONESIA',
  'Nomor Rekening;1234567890',
  'Periode;01/12/2026 - 31/12/2026',
  'Tanggal Transaksi;Uraian;Debet;Kredit;Saldo',
  '01/12/2026;GAJI PT MAJU;0,00;12.500.000,00;15.450.000,00',
  '02/12/2026;TRF KE DANA;150.000,00;0,00;15.300.000,00',
  '03/12/2026;"BELANJA; INDOMARET";75.500,00;;15.224.500,00',
  'Saldo Akhir;;;;15.224.500,00',
  'Dokumen ini dicetak otomatis',
].join('\n')
assert.equal(deteksiPemisah(bri), ';')
const hasilBri = parseMutasiCsv(bri)
assert.equal(hasilBri.pemetaan.mode, 'debitkredit')
assert.equal(hasilBri.dilewatiAwal, 4)
assert.equal(hasilBri.hasil.length, 3)
assert.deepEqual(
  hasilBri.hasil.map((h) => [h.tanggal, h.jenis, h.jumlah]),
  [
    ['2026-12-01', 'pemasukan', 12500000],
    ['2026-12-02', 'pengeluaran', 150000],
    ['2026-12-03', 'pengeluaran', 75500],
  ],
)
assert.equal(hasilBri.hasil[2].keterangan, 'BELANJA; INDOMARET')
assert.equal(hasilBri.gagal.length, 2) // footer tidak ikut impor

// Format BCA-like: koma, nominal internasional + DB/CR, saldo diabaikan.
const bca = [
  'Tanggal,Keterangan,Cabang,Jumlah,,Saldo',
  '01/12/2026,GAJI,,"12,500,000.00 CR",,"15,450,000.00"',
  '02/12/2026,QRIS KOPI,,"35,000.00 DB",,"15,415,000.00"',
].join('\n')
const hasilBca = parseMutasiCsv(bca)
assert.equal(hasilBca.pemetaan.mode, 'bertanda')
assert.deepEqual(
  hasilBca.hasil.map((h) => [h.jenis, h.jumlah]),
  [['pemasukan', 12500000], ['pengeluaran', 35000]],
)

// Tab + ISO + nominal bertanda.
const tab = 'Date\tDescription\tAmount\tBalance\n2026-12-01\tSalary\t5000000\t6000000\n2026-12-02\tRent\t-1500000\t4500000'
assert.equal(deteksiPemisah(tab), '\t')
const hasilTab = parseMutasiCsv(tab)
assert.deepEqual(
  hasilTab.hasil.map((h) => [h.tanggal, h.jenis, h.jumlah]),
  [['2026-12-01', 'pemasukan', 5000000], ['2026-12-02', 'pengeluaran', 1500000]],
)

// Debit+kredit sekaligus dan nominal nol = gagal, tidak ditebak.
const rusak = [
  'Tanggal;Keterangan;Debet;Kredit',
  '01/12/2026;ANEH;10.000;10.000',
  '02/12/2026;NOL;0;0',
  '03/12/2026;OK;5.000;',
].join('\n')
const hasilRusak = parseMutasiCsv(rusak)
assert.equal(hasilRusak.hasil.length, 1)
assert.deepEqual(hasilRusak.gagal.map((g) => g.alasan), ['debit_kredit', 'nominal'])

// Pemetaan manual pengguna menimpa tebakan.
const manual = parseMutasiCsv(bca, {
  pemetaan: { tanggal: 0, keterangan: 1, mode: 'bertanda', nominal: 3, debit: -1, kredit: -1 },
})
assert.equal(manual.hasil.length, 2)

// Duplikat: terhadap data ada (multiset) dan di dalam file.
const ada = [
  { akunId: 'a1', tanggal: '2026-12-01', jumlah: 12500000, catatan: 'Gaji PT Maju', deleted: false },
  { akunId: 'a2', tanggal: '2026-12-02', jumlah: 150000, catatan: 'TRF KE DANA', deleted: false },
]
const ditandai = tandaiDuplikat(
  [...hasilBri.hasil, { ...hasilBri.hasil[1], no: 99 }],
  ada,
  'a1',
)
assert.equal(ditandai[0].duplikat, 'ada') // keterangan beda kapital tetap cocok
assert.equal(ditandai[1].duplikat, null) // rekening lain bukan duplikat
assert.equal(ditandai[3].duplikat, 'file')

// Kategori: aturan lokal hanya untuk jenis yang sama; ragu = kosong.
const kategori = [
  { id: 'k5', nama: 'Gaji Pokok', jenis: 'pemasukan' },
  { id: 'k1', nama: 'Makanan', jenis: 'pengeluaran' },
]
const aturan = [{ kata: 'gaji', kategoriId: 'k5' }, { kata: 'kopi', kategoriId: 'k5' }]
assert.equal(tebakKategoriId('GAJI PT MAJU', 'pemasukan', aturan, kategori), 'k5')
assert.equal(tebakKategoriId('KOPI PAGI', 'pengeluaran', aturan, kategori), '')
assert.equal(tebakKategoriId('TRF KE DANA', 'pengeluaran', aturan, kategori), '')

// Rencana: pemasukan dulu (saldo tak minus di tengah), akhir minus diblokir.
const rencana = rencanaImpor(
  [
    { tanggal: '2026-12-02', jam: '', jenis: 'pengeluaran', jumlah: 900000 },
    { tanggal: '2026-12-01', jam: '', jenis: 'pemasukan', jumlah: 1000000 },
  ],
  0,
)
assert.equal(rencana.urutan[0].jenis, 'pemasukan')
assert.equal(rencana.saldoAkhir, 100000)
assert.equal(rencana.aman, true)
assert.equal(rencanaImpor([{ tanggal: '2026-12-02', jenis: 'pengeluaran', jumlah: 900000 }], 100000).aman, false)

console.log('imporCsv: semua tes lulus')
