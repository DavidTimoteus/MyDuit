import assert from 'node:assert/strict'
import { imporBackupKeSupabase, petakanBackup, terapkanPilihanImpor, verifikasiImpor } from './imporSupabase.js'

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
  async pastikanMigrasiLengkap() { panggilan.push(['gerbang', 'migrasi']) },
  async imporBaris(tabel, rows) { panggilan.push(['impor', tabel, rows]) },
  async tautkanPembayaranImpor(txId, bayarId) { panggilan.push(['tautkan', txId, bayarId]) },
  async rebuildSisaUtang() { panggilan.push(['rebuild', 'utang']) },
  async rebuildSaldoCache() {
    panggilan.push(['rebuild', 'akun'])
    return [{ akun_id: baris.akun[0].id, saldo_cache: 100000 }]
  },
}
await imporBackupKeSupabase(adaptor, baris)
assert.deepEqual(
  panggilan.map((p) => p.slice(0, 2)),
  [
    ['gerbang', 'migrasi'],
    ['impor', 'akun'],
    ['impor', 'kategori'],
    ['impor', 'utang'],
    ['impor', 'transaksi'],
    ['impor', 'pembayaran_utang'],
    ['impor', 'budget'],
    ['tautkan', baris.transaksi[0].id],
    ['rebuild', 'utang'],
    ['rebuild', 'akun'],
  ],
)
assert.equal(panggilan[4][2][0].pembayaran_utang_id, undefined)
assert.equal(panggilan[7][2], baris.pembayaran_utang[0].id)

// V-11: masalah verifikasi memblokir sebelum baris pertama dikirim.
const dataBermasalah = structuredClone(data)
dataBermasalah.transaksi[0].akunId = null
const barisBermasalah = await petakanBackup(dataBermasalah, userId)
const masalah = verifikasiImpor(dataBermasalah, barisBermasalah)
assert.ok(masalah.some((m) => m.includes('tanpa rekening')))
let terkirim = 0
await assert.rejects(
  imporBackupKeSupabase({ async imporBaris() { terkirim += 1 } }, barisBermasalah, masalah),
  /diblokir/,
)
assert.equal(terkirim, 0)

// F-10 staging: referensi menggantung memblokir sebelum RPC impor apa pun,
// bukan mendarat diam-diam di akun pertama / gagal di tengah impor parsial.
for (const [nama, ubah, pola] of [
  ['akun transaksi hilang', (d) => { d.transaksi[0].akunId = 'akun-hilang' }, /menunjuk rekening/],
  ['utang pembayaran hilang', (d) => { d.pembayaranUtang[0].utangId = 'utang-hilang' }, /menunjuk utang/],
  ['transaksi pasangan hilang', (d) => { d.pembayaranUtang[0].transaksiId = 'tx-hilang' }, /tanpa transaksi pasangan/],
  ['akun pembayaran hilang', (d) => { d.pembayaranUtang[0].akunId = null }, /pembayaran aktif tanpa rekening/],
  ['kredit di bawah jumlah', (d) => { d.pembayaranUtang[0].kredit = 5000 }, /nominalnya tidak valid/],
  // F-06/F-10: pasangan pembayaran-transaksi tidak cocok (utang/akun/status
  // hapus beda) memblokir di staging, bukan lolos tautkan lalu hapus
  // pembayaran selamanya konflik di server (0028).
  ['utang pasangan beda', (d) => {
    d.utang.push({ id: 'u2', namaPihak: 'Lain', arah: 'utang', tipe: 'Utang', total: 10000, sisa: 10000, deleted: false })
    d.transaksi[0].utangId = 'u2'
  }, /pasangan.*tidak cocok/],
  ['akun pasangan beda', (d) => {
    d.akun.push({ id: 'a2', nama: 'Bank', saldo: 0, deleted: false })
    d.pembayaranUtang[0].akunId = 'a2'
  }, /pasangan.*tidak cocok/],
  ['status hapus pasangan beda', (d) => { d.pembayaranUtang[0].deleted = true }, /pasangan.*tidak cocok/],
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

// Pilihan eksplisit user untuk baris tanpa rekening / pasangan akun beda:
// data backup asli tidak diubah, tanpa pilihan impor tetap terblokir.
{
  const tanpaAkun = structuredClone(data)
  tanpaAkun.akun.push({ id: 'a2', nama: 'Bank', saldo: 0, deleted: false })
  tanpaAkun.transaksi[0].akunId = null
  tanpaAkun.pembayaranUtang[0].akunId = null
  const dipilih = terapkanPilihanImpor(tanpaAkun, { akunTujuanId: 'a2' })
  assert.equal(dipilih.transaksi[0].akunId, 'a2')
  assert.equal(dipilih.pembayaranUtang[0].akunId, 'a2')
  assert.equal(tanpaAkun.transaksi[0].akunId, null, 'data asli tidak diubah')
  assert.deepEqual(verifikasiImpor(dipilih, await petakanBackup(dipilih, userId)), [])
  // Akun tujuan yang tidak ada di backup tidak mengisi apa pun.
  const tujuanHilang = terapkanPilihanImpor(tanpaAkun, { akunTujuanId: 'akun-hilang' })
  assert.equal(tujuanHilang.transaksi[0].akunId, null)
  assert.ok(verifikasiImpor(tujuanHilang, await petakanBackup(tujuanHilang, userId)).length > 0)

  const bedaAkun = structuredClone(data)
  bedaAkun.akun.push({ id: 'a2', nama: 'Bank', saldo: 0, deleted: false })
  bedaAkun.pembayaranUtang[0].akunId = 'a2'
  const ikutTransaksi = terapkanPilihanImpor(bedaAkun, { akunPasangan: 'transaksi' })
  assert.equal(ikutTransaksi.pembayaranUtang[0].akunId, 'a1')
  assert.deepEqual(verifikasiImpor(ikutTransaksi, await petakanBackup(ikutTransaksi, userId)), [])
  const ikutPembayaran = terapkanPilihanImpor(bedaAkun, { akunPasangan: 'pembayaran' })
  assert.equal(ikutPembayaran.transaksi[0].akunId, 'a2')
  assert.deepEqual(verifikasiImpor(ikutPembayaran, await petakanBackup(ikutPembayaran, userId)), [])
  assert.equal(bedaAkun.pembayaranUtang[0].akunId, 'a2', 'data asli tidak diubah')
}

console.log('imporSupabase.test: OK')

// F-02: hasil rebuild server yang beda dari saldo backup memblokir selesai.
await assert.rejects(
  imporBackupKeSupabase({
    async pastikanMigrasiLengkap() {},
    async imporBaris() {},
    async tautkanPembayaranImpor() {},
    async rebuildSisaUtang() {},
    async rebuildSaldoCache() { return [{ akun_id: baris.akun[0].id, saldo_cache: 99999 }] },
  }, baris),
  /selisih saldo/,
)

// F-02: adaptor tanpa rebuildSisaUtang memblokir sebelum baris terkirim,
// sisa utang payload tidak boleh dipercaya begitu saja.
let terkirimTanpaRebuild = 0
await assert.rejects(
  imporBackupKeSupabase({
    async pastikanMigrasiLengkap() {},
    async imporBaris() { terkirimTanpaRebuild += 1 },
    async tautkanPembayaranImpor() {},
    async rebuildSaldoCache() { return [] },
  }, baris),
  /rebuildSisaUtang/,
)
assert.equal(terkirimTanpaRebuild, 0)

// Gerbang migrasi wajib di jalur impor juga (bukan hanya sinkron):
// adaptor tanpa gerbang / gerbang gagal = nol baris terkirim.
for (const adaptorGerbang of [
  { async imporBaris() { terkirimTanpaRebuild += 1 }, async tautkanPembayaranImpor() {}, async rebuildSisaUtang() {}, async rebuildSaldoCache() { return [] } },
  { async pastikanMigrasiLengkap() { throw new Error('MIGRASI_BELUM_LENGKAP: uji') }, async imporBaris() { terkirimTanpaRebuild += 1 }, async tautkanPembayaranImpor() {}, async rebuildSisaUtang() {}, async rebuildSaldoCache() { return [] } },
]) {
  await assert.rejects(imporBackupKeSupabase(adaptorGerbang, baris), /pastikanMigrasiLengkap|MIGRASI_BELUM_LENGKAP/)
}
assert.equal(terkirimTanpaRebuild, 0)
