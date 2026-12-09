import assert from 'node:assert/strict'
import { imporBackupKeSupabase, petakanBackup, verifikasiImpor } from './imporSupabase.js'

const userId = '11111111-1111-4111-8111-111111111111'
const data = {
  akun: [{ id: 'a1', nama: 'Dompet', saldo: 100000, deleted: false }],
  kategori: [{ id: 'k1', nama: 'Makanan', jenis: 'pengeluaran', deleted: false }],
  utang: [{ id: 'u1', namaPihak: 'Toko', arah: 'utang', tipe: 'Utang', total: 30000, sisa: 20000, deleted: false }],
  transaksi: [{
    id: 't1', jenis: 'pengeluaran', jumlah: 10000, akunId: 'a1', kategoriId: 'k1',
    utangId: 'u1', pembayaranUtangId: 'p1', tanggal: '2026-12-09', jam: '10:00',
    catatan: 'Bayar utang Toko', deleted: false,
  }],
  pembayaranUtang: [{
    id: 'p1', utangId: 'u1', transaksiId: 't1', akunId: 'a1', jumlah: 10000,
    kredit: 10000, tanggal: '2026-12-09', deleted: false,
  }],
  // Firestore menyimpan bulan 0-11: 11 berarti Desember.
  budget: [{ id: 'b1', kategoriId: 'k1', bulan: 11, tahun: 2026, limitNominal: 500000, deleted: false }],
}

const baris = await petakanBackup(data, userId)
assert.equal(baris.budget.length, 1)
assert.match(baris.budget[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
assert.equal(baris.budget[0].bulan, '2026-12')
assert.equal(baris.budget[0].batas, 500000)
assert.equal('_urutan' in baris.budget[0], false)
assert.deepEqual(verifikasiImpor(data, baris), [])
// F-02: saldo backup 100000, delta transaksi -10000 -> saldo_awal turunan
// 110000; cache yang dikirim hanya saldo_awal, final dibangun server.
assert.equal(baris.akun[0].saldo_awal, 110000)
assert.equal(baris.akun[0].saldo_cache, 110000)

const panggilan = []
const adaptor = {
  async imporBaris(tabel, rows) { panggilan.push(['impor', tabel, rows]) },
  async perbaruiBaris(tabel, id, patch) { panggilan.push(['perbarui', tabel, id, patch]) },
  async rebuildSaldoCache() {
    panggilan.push(['rebuild', 'akun'])
    return [{ akun_id: baris.akun[0].id, saldo_cache: 100000 }]
  },
}
await imporBackupKeSupabase(adaptor, baris)
assert.deepEqual(
  panggilan.map((p) => p.slice(0, 2)),
  [
    ['impor', 'akun'],
    ['impor', 'kategori'],
    ['impor', 'utang'],
    ['impor', 'transaksi'],
    ['impor', 'pembayaran_utang'],
    ['impor', 'budget'],
    ['perbarui', 'transaksi'],
    ['rebuild', 'akun'],
  ],
)
assert.equal(panggilan[3][2][0].pembayaran_utang_id, undefined)
assert.equal(panggilan[6][2], baris.transaksi[0].id)
assert.deepEqual(panggilan[6][3], { pembayaran_utang_id: baris.pembayaran_utang[0].id })

// V-11: masalah verifikasi memblokir sebelum baris pertama dikirim.
const dataBermasalah = structuredClone(data)
dataBermasalah.transaksi[0].akunId = null
const barisBermasalah = await petakanBackup(dataBermasalah, userId)
const masalah = verifikasiImpor(dataBermasalah, barisBermasalah)
assert.ok(masalah.some((m) => m.includes('tanpa akun')))
let terkirim = 0
await assert.rejects(
  imporBackupKeSupabase({ async imporBaris() { terkirim += 1 } }, barisBermasalah, masalah),
  /diblokir/,
)
assert.equal(terkirim, 0)

// F-10 staging: referensi menggantung memblokir sebelum RPC impor apa pun,
// bukan mendarat diam-diam di akun pertama / gagal di tengah impor parsial.
for (const [nama, ubah, pola] of [
  ['akun transaksi hilang', (d) => { d.transaksi[0].akunId = 'akun-hilang' }, /menunjuk akun/],
  ['utang pembayaran hilang', (d) => { d.pembayaranUtang[0].utangId = 'utang-hilang' }, /menunjuk utang/],
  ['transaksi pasangan hilang', (d) => { d.pembayaranUtang[0].transaksiId = 'tx-hilang' }, /tanpa transaksi pasangan/],
  ['akun pembayaran hilang', (d) => { d.pembayaranUtang[0].akunId = null }, /pembayaran aktif tanpa akun/],
  ['kredit di bawah jumlah', (d) => { d.pembayaranUtang[0].kredit = 5000 }, /nominalnya tidak valid/],
]) {
  const rusak = structuredClone(data)
  ubah(rusak)
  const barisRusak = await petakanBackup(rusak, userId)
  const masalahRusak = verifikasiImpor(rusak, barisRusak)
  assert.ok(masalahRusak.some((m) => pola.test(m)), `${nama}: ${masalahRusak.join('; ')}`)
  let terkirimRusak = 0
  await assert.rejects(
    imporBackupKeSupabase({ async imporBaris() { terkirimRusak += 1 } }, barisRusak, masalahRusak),
    /diblokir/,
  )
  assert.equal(terkirimRusak, 0, nama)
}

console.log('imporSupabase.test: OK')

// F-02: hasil rebuild server yang beda dari saldo backup memblokir selesai.
await assert.rejects(
  imporBackupKeSupabase({
    async imporBaris() {},
    async perbaruiBaris() {},
    async rebuildSaldoCache() { return [{ akun_id: baris.akun[0].id, saldo_cache: 99999 }] },
  }, baris),
  /selisih saldo/,
)
